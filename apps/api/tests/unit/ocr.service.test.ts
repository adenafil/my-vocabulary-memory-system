import { beforeEach, describe, expect, test } from "bun:test";
import sharp from "sharp";
import { AppError } from "../../src/http/errors";
import { FakeCaptureRepository } from "../helpers/fake-capture-repository";
import { FakeObjectStorage } from "../helpers/fake-object-storage";
import {
  OcrService,
  chooseBlockReading,
  isOcrNoiseWord,
  LOOSE_THRESHOLD,
  padPixelCrop,
  parseTesseractTsv,
  preprocessOcrCrop,
  regionToPixelCrop,
  repairMisreadCapitalI,
  STRICT_THRESHOLD,
  stripDialogueMarkers,
  type OcrReading,
  type OcrVariant,
  type TesseractRunner,
} from "../../src/modules/captures/ocr.service";

const captures = new FakeCaptureRepository();
const storage = new FakeObjectStorage();
const tesseractAvailable = Boolean(Bun.which("tesseract"));
let imageBytes: Uint8Array;

async function seedCapture(kind: "image" | "text" = "image", width = 200, height = 100): Promise<string> {
  const id = crypto.randomUUID();
  await captures.create({
    id,
    kind,
    textContent: kind === "text" ? "A saved passage" : null,
    objectKey: kind === "image" ? "display.webp" : null,
    thumbnailObjectKey: null,
    originalFilename: null,
    mimeType: kind === "image" ? "image/webp" : null,
    byteSize: kind === "image" ? imageBytes.byteLength : null,
    width: kind === "image" ? width : null,
    height: kind === "image" ? height : null,
    mediaVersion: 1,
    contentHash: `${kind}-${id}`,
  });
  return id;
}

function makeService(runner: TesseractRunner, options: { maxConcurrent?: number; timeoutMs?: number } = {}) {
  return new OcrService({ repository: captures, storage }, { runner, ...options });
}

beforeEach(async () => {
  captures.captures.clear();
  storage.reset();
  imageBytes = new Uint8Array(await sharp({
    create: { width: 200, height: 100, channels: 3, background: "#101010" },
  }).webp().toBuffer());
  storage.objects.set("display.webp", { bytes: imageBytes, metadata: { contentType: "image/webp" } });
});

describe("OCR region mapping", () => {
  test("maps normalized fractions onto pixel bounds", () => {
    expect(regionToPixelCrop({ x: 0.25, y: 0.5, width: 0.5, height: 0.25 }, 200, 100))
      .toEqual({ left: 50, top: 50, width: 100, height: 25 });
  });

  test("clamps a region that reaches the image edge", () => {
    expect(regionToPixelCrop({ x: 0.9, y: 0.9, width: 0.2, height: 0.2 }, 200, 100))
      .toEqual({ left: 180, top: 90, width: 20, height: 10 });
  });

  test("pads a tight crop so ascenders and descenders survive", () => {
    expect(padPixelCrop({ left: 100, top: 50, width: 200, height: 100 }, 1_280, 616))
      .toEqual({ left: 94, top: 41, width: 212, height: 118 });
  });

  test("clamps padding to the image bounds", () => {
    expect(padPixelCrop({ left: 2, top: 1, width: 5, height: 5 }, 100, 50))
      .toEqual({ left: 0, top: 0, width: 11, height: 10 });
  });
});

describe("OCR preprocessing", () => {
  test("upscales four times and pads the crop with a quiet zone", async () => {
    const prepared = await preprocessOcrCrop(imageBytes, { left: 20, top: 10, width: 60, height: 20 });
    const metadata = await sharp(prepared).metadata();
    expect(metadata.width).toBe(60 * 4 + 40);
    expect(metadata.height).toBe(20 * 4 + 40);
    expect(metadata.format).toBe("png");
  });

  test("drops the alpha channel so negate cannot make the crop transparent", async () => {
    const transparent = new Uint8Array(await sharp({
      create: { width: 80, height: 40, channels: 4, background: { r: 16, g: 16, b: 16, alpha: 1 } },
    }).png().toBuffer());
    const prepared = await preprocessOcrCrop(transparent, { left: 0, top: 0, width: 80, height: 40 });
    const stats = await sharp(prepared).stats();
    expect(stats.channels).toHaveLength(3);
    expect(stats.channels[0]?.max).toBe(255);
  });

  test("keeps an off-white background out of the text mask", async () => {
    const block = await sharp({
      create: { width: 20, height: 10, channels: 3, background: "#ffffff" },
    }).png().toBuffer();
    const image = await sharp({
      create: { width: 80, height: 40, channels: 3, background: "#dcdcdc" },
    }).composite([{ input: block, left: 30, top: 15 }]).png().toBuffer();

    const prepared = await preprocessOcrCrop(image, { left: 0, top: 0, width: 80, height: 40 });
    const { data, info } = await sharp(prepared).grayscale().raw().toBuffer({ resolveWithObject: true });
    const sample = (x: number, y: number) => data[y * info.width + x];

    // The off-white scene behind the subtitle must stay background (white after
    // the invert), while the pure-white glyph fill becomes the text (black).
    expect(sample(20, 20)).toBe(255);
    expect(sample(30 * 4 + 20 + 10, 15 * 4 + 20 + 5)).toBe(0);
  });

  test("the loose pass admits faded glyph fill the strict pass sheds", async () => {
    // A subtitle whose white fill flattened to 230 on a compressed frame: the
    // strict threshold erases it while the loose threshold still forms text.
    const target = await sharp({
      create: { width: 16, height: 8, channels: 3, background: "#e6e6e6" },
    }).png().toBuffer();
    const image = await sharp({
      create: { width: 64, height: 32, channels: 3, background: "#101010" },
    }).composite([{ input: target, left: 24, top: 12 }]).png().toBuffer();
    const { data, info } = await sharp(image).grayscale().raw().toBuffer({ resolveWithObject: true });
    const sample = (x: number, y: number) => data[y * info.width + x];
    expect(sample(28, 16)).toBe(230);

    const strictMask = await preprocessOcrCrop(image, { left: 0, top: 0, width: 64, height: 32 }, STRICT_THRESHOLD);
    const looseMask = await preprocessOcrCrop(image, { left: 0, top: 0, width: 64, height: 32 }, LOOSE_THRESHOLD);
    const readMask = async (prepared: Buffer) => {
      const raw = await sharp(prepared).grayscale().raw().toBuffer({ resolveWithObject: true });
      return (x: number, y: number) => raw.data[y * raw.info.width + x];
    };
    const strictSample = await readMask(strictMask);
    const looseSample = await readMask(looseMask);
    // After the invert the faded block is background (white) under the strict
    // threshold and text (black) under the loose one. The centre of the block
    // lands inside the 4x upscale plus the 20px quiet border.
    expect(strictSample(28 * 4 + 20, 16 * 4 + 20)).toBe(255);
    expect(looseSample(28 * 4 + 20, 16 * 4 + 20)).toBe(0);
  });
});

describe("Tesseract TSV cleanup", () => {
  const header = [
    "level", "page_num", "block_num", "par_num", "line_num", "word_num",
    "left", "top", "width", "height", "conf", "text",
  ].join("\t");
  const row = (line: number, word: number, left: number, confidence: number, text: string) =>
    ["5", "1", "1", "1", String(line), String(word), String(left), "10", "20", "20", String(confidence), text].join("\t");

  test("drops the specular junk from the production frame and strips dialogue dashes", () => {
    const tsv = [
      header,
      row(1, 1, 0, 68, "Q"),
      row(2, 1, 0, 57, "-"),
      row(2, 2, 100, 92, "-"),
      row(2, 3, 200, 96, "Our"),
      row(2, 4, 300, 96, "boy"),
      row(3, 1, 0, 33, "\""),
      row(3, 2, 100, 44, "*o"),
      row(3, 3, 200, 42, "iC"),
      row(3, 4, 300, 0, "d"),
      row(3, 5, 400, 74, "-"),
      row(3, 6, 500, 87, "What?"),
    ].join("\n");

    expect(parseTesseractTsv(tsv)).toEqual({
      text: "Our boy\nWhat?",
      confidence: 89,
      weakWords: 0,
      noiseWords: 4,
    });
  });

  test("keeps weak real words and common short words so the warning still works", () => {
    const tsv = [
      header,
      row(1, 1, 0, 64, "here's"),
      row(1, 2, 100, 50, "is"),
      row(1, 3, 200, 30, "a"),
      row(1, 4, 300, 45, "nave"),
    ].join("\n");

    const result = parseTesseractTsv(tsv);
    expect(result.text).toBe("here's is a nave");
    expect(result.weakWords).toBe(4);
    expect(result.noiseWords).toBe(0);
  });

  test("knows which short weak tokens are plausible words", () => {
    expect(isOcrNoiseWord("Q", 68)).toBe(true);
    expect(isOcrNoiseWord("*o", 44)).toBe(true);
    expect(isOcrNoiseWord("iC", 42)).toBe(true);
    expect(isOcrNoiseWord("d", 0)).toBe(true);
    expect(isOcrNoiseWord("\"", 33)).toBe(true);
    expect(isOcrNoiseWord("-", 57)).toBe(true);
    expect(isOcrNoiseWord("is", 50)).toBe(false);
    expect(isOcrNoiseWord("a", 30)).toBe(false);
    expect(isOcrNoiseWord("here's", 64)).toBe(false);
    expect(isOcrNoiseWord("nave", 45)).toBe(false);
  });

  test("strips one or more dialogue markers but leaves attached dashes", () => {
    expect(stripDialogueMarkers("- Our boy here's getting hitched.")).toBe("Our boy here's getting hitched.");
    expect(stripDialogueMarkers("- - Our boy here's getting hitched.")).toBe("Our boy here's getting hitched.");
    expect(stripDialogueMarkers("— What?")).toBe("What?");
    expect(stripDialogueMarkers("-word")).toBe("-word");
    expect(stripDialogueMarkers("-1 degree")).toBe("-1 degree");
  });

  test("repairs a capital I misread as a pipe or bracket", () => {
    const tsv = [
      header,
      row(1, 1, 0, 95, "|"),
      row(1, 2, 100, 95, "was"),
      row(1, 3, 200, 95, "late."),
      row(2, 1, 0, 95, "["),
      row(2, 2, 100, 95, "don't"),
      row(2, 3, 200, 95, "know."),
      row(3, 1, 0, 95, "[t's"),
      row(3, 2, 100, 95, "not"),
      row(3, 3, 200, 95, "me."),
      row(4, 1, 0, 95, "['m"),
      row(4, 2, 100, 95, "trying."),
      row(5, 1, 0, 95, "[MUSIC"),
      row(5, 2, 100, 95, "PLAYING]"),
      row(6, 1, 0, 95, "office."),
      row(6, 2, 100, 95, "|"),
    ].join("\n");

    expect(parseTesseractTsv(tsv).text).toBe("I was late.\nI don't know.\nIt's not me.\nI'm trying.\n[MUSIC PLAYING]\noffice.");
    expect(repairMisreadCapitalI(["[", "laughs]"])).toEqual(["[", "laughs]"]);
    expect(repairMisreadCapitalI(["[MUSIC", "PLAYING]"])).toEqual(["[MUSIC", "PLAYING]"]);
    expect(repairMisreadCapitalI(["[", "MUSIC", "|", "PLAYING]"])).toEqual(["[", "MUSIC", "|", "PLAYING]"]);
    expect(repairMisreadCapitalI(["office.", "|"])).toEqual(["office."]);
    expect(repairMisreadCapitalI(["|"])).toEqual([]);
  });
});

describe("OcrService", () => {
  test("reads both threshold variants and finishes a two-line block", async () => {
    const seen: Array<{ psm: number; variant?: OcrVariant }> = [];
    const runner: TesseractRunner = async (_image, { psm, variant }) => {
      seen.push({ psm, variant });
      return psm === 7 ? { text: "me lip.", confidence: 95, weakWords: 0 } : { text: "Coffee-shop boy is giving me lip.\nHang on.", confidence: 72, weakWords: 0 };
    };
    const captureId = await seedCapture();
    const result = await makeService(runner).extract(captureId, { x: 0.1, y: 0.8, width: 0.8, height: 0.15 }, "eng");
    expect(result).toEqual({ text: "Coffee-shop boy is giving me lip.\nHang on.", psm: 6, confidence: 72, weakWords: 0 });
    expect(seen).toEqual([
      { psm: 6, variant: "strict" },
      { psm: 6, variant: "loose" },
    ]);
  });

  test("keeps the full block when the loose reading lost words", async () => {
    const runner: TesseractRunner = async (_image, { variant }) => (
      variant === "loose"
        ? { text: "until you marry the doctor,\nhave your own Irish brood.", confidence: 96, weakWords: 0 }
        : { text: "Wait until you marry the doctor,\nyou'll have your own Irish brood.", confidence: 95, weakWords: 0 }
    );
    const captureId = await seedCapture();
    const result = await makeService(runner).extract(captureId, { x: 0.1, y: 0.8, width: 0.8, height: 0.15 }, "eng");
    expect(result.text).toBe("Wait until you marry the doctor,\nyou'll have your own Irish brood.");
    expect(result.confidence).toBe(95);
  });

  test("trusts confidence when both variants read the same block", async () => {
    const runner: TesseractRunner = async (_image, { variant }) => (
      variant === "loose"
        ? { text: "shelled out for the, uh,\npay-per-view here.", confidence: 88.6, weakWords: 0 }
        : { text: "shelled out for the, uh,\npay-per-view here.", confidence: 72.3, weakWords: 0 }
    );
    const captureId = await seedCapture();
    const result = await makeService(runner).extract(captureId, { x: 0.1, y: 0.8, width: 0.8, height: 0.15 }, "eng");
    expect(result.text).toBe("shelled out for the, uh,\npay-per-view here.");
    expect(result.confidence).toBe(89);
  });

  test("falls back to the strict image when the loose mask swallows a bright background", async () => {
    const seen: Array<{ psm: number; variant?: OcrVariant }> = [];
    const runner: TesseractRunner = async (_image, { psm, variant }) => {
      seen.push({ psm, variant });
      return psm === 7
        ? { text: "Isn't that swell?", confidence: 97, weakWords: 0 }
        : variant === "loose"
          ? { text: "", confidence: 0, weakWords: 0 }
          : { text: "Isn't that swell?", confidence: 96, weakWords: 0 };
    };
    const captureId = await seedCapture();
    const result = await makeService(runner).extract(captureId, { x: 0.2, y: 0.86, width: 0.6, height: 0.1 }, "eng");
    expect(result).toEqual({ text: "Isn't that swell?", psm: 7, confidence: 97, weakWords: 0 });
    expect(seen).toEqual([
      { psm: 6, variant: "strict" },
      { psm: 6, variant: "loose" },
      { psm: 7, variant: "strict" },
    ]);
  });

  test("tries the strict single-line pass before trusting a loose-only token", async () => {
    // A flooded loose mask can emit a short junk token ("|") instead of
    // nothing, which must not suppress the psm 7 fallback the empty strict
    // block used to get.
    const seen: Array<{ psm: number; variant?: OcrVariant }> = [];
    const runner: TesseractRunner = async (_image, { psm, variant }) => {
      seen.push({ psm, variant });
      if (psm === 7 && variant === "strict") return { text: "Isn't that swell?", confidence: 93, weakWords: 0 };
      if (psm === 6 && variant === "loose") return { text: "|", confidence: 49, weakWords: 1 };
      return { text: "", confidence: 0, weakWords: 0 };
    };
    const captureId = await seedCapture();
    const result = await makeService(runner).extract(captureId, { x: 0.2, y: 0.86, width: 0.6, height: 0.1 }, "eng");
    expect(result).toEqual({ text: "Isn't that swell?", psm: 7, confidence: 93, weakWords: 0 });
    expect(seen).toEqual([
      { psm: 6, variant: "strict" },
      { psm: 6, variant: "loose" },
      { psm: 7, variant: "strict" },
    ]);
  });

  test("keeps a loose-only reading when the strict single-line pass runs out of time", async () => {
    const runner: TesseractRunner = async (_image, { psm, variant }) => {
      if (psm === 7 && variant === "strict") {
        throw new AppError("OCR_TIMEOUT", "Text extraction took too long. Try a smaller crop.", 503);
      }
      return variant === "loose" && psm === 6
        ? { text: "Isn't that swell?", confidence: 91, weakWords: 0 }
        : { text: "", confidence: 0, weakWords: 0 };
    };
    const captureId = await seedCapture();
    const result = await makeService(runner).extract(captureId, { x: 0.2, y: 0.86, width: 0.6, height: 0.1 }, "eng");
    expect(result).toEqual({ text: "Isn't that swell?", psm: 6, confidence: 91, weakWords: 0 });
  });

  test("prefers a fuller loose line over a strict single-line fragment", async () => {
    const runner: TesseractRunner = async (_image, { psm, variant }) => {
      if (variant === "loose" && psm === 6) return { text: "Isn't that swell?", confidence: 90, weakWords: 0 };
      if (variant === "strict" && psm === 7) return { text: "swell?", confidence: 96, weakWords: 0 };
      return { text: "", confidence: 0, weakWords: 0 };
    };
    const captureId = await seedCapture();
    const result = await makeService(runner).extract(captureId, { x: 0.2, y: 0.86, width: 0.6, height: 0.1 }, "eng");
    expect(result).toEqual({ text: "Isn't that swell?", psm: 6, confidence: 90, weakWords: 0 });
  });

  test("trusts a two-line loose block without a strict single-line pass", async () => {
    const seen: Array<{ psm: number; variant?: OcrVariant }> = [];
    const runner: TesseractRunner = async (_image, { psm, variant }) => {
      seen.push({ psm, variant });
      return variant === "loose" && psm === 6
        ? { text: "Towel and robe upstairs.\nGo.", confidence: 88, weakWords: 0 }
        : { text: "", confidence: 0, weakWords: 0 };
    };
    const captureId = await seedCapture();
    const result = await makeService(runner).extract(captureId, { x: 0.1, y: 0.8, width: 0.8, height: 0.15 }, "eng");
    expect(result).toEqual({ text: "Towel and robe upstairs.\nGo.", psm: 6, confidence: 88, weakWords: 0 });
    expect(seen).toEqual([
      { psm: 6, variant: "strict" },
      { psm: 6, variant: "loose" },
    ]);
  });

  test("keeps the strict block when the loose pass runs out of time", async () => {
    const runner: TesseractRunner = async (_image, { variant }) => {
      if (variant === "loose") {
        throw new AppError("OCR_TIMEOUT", "Text extraction took too long. Try a smaller crop.", 503);
      }
      return { text: "Towel and robe upstairs.\nGo.", confidence: 90, weakWords: 0 };
    };
    const captureId = await seedCapture();
    const result = await makeService(runner).extract(captureId, { x: 0.1, y: 0.8, width: 0.8, height: 0.15 }, "eng");
    expect(result).toEqual({ text: "Towel and robe upstairs.\nGo.", psm: 6, confidence: 90, weakWords: 0 });
  });

  test("keeps the block when the single-line follow-up runs out of time", async () => {
    const runner: TesseractRunner = async (_image, { psm }) => {
      if (psm === 7) {
        throw new AppError("OCR_TIMEOUT", "Text extraction took too long. Try a smaller crop.", 503);
      }
      return { text: "Isn't that swell?", confidence: 84, weakWords: 0 };
    };
    const captureId = await seedCapture();
    const result = await makeService(runner).extract(captureId, { x: 0.2, y: 0.86, width: 0.6, height: 0.1 }, "eng");
    expect(result).toEqual({ text: "Isn't that swell?", psm: 6, confidence: 84, weakWords: 0 });
  });

  test("shares the read budget between the variant passes", async () => {
    const budgets: number[] = [];
    const runner: TesseractRunner = async (_image, { timeoutMs }) => {
      budgets.push(timeoutMs);
      await Bun.sleep(40);
      return { text: "Towel and robe upstairs.\nGo.", confidence: 90, weakWords: 0 };
    };
    const captureId = await seedCapture();
    const result = await makeService(runner, { timeoutMs: 200 }).extract(
      captureId,
      { x: 0.1, y: 0.8, width: 0.8, height: 0.15 },
      "eng",
    );
    expect(result.text).toContain("Towel");
    // The deadline is taken just before the first read, so a clock tick can
    // shave a millisecond off the first budget; only the ordering matters.
    const firstBudget = budgets[0] ?? 0;
    const secondBudget = budgets[1] ?? 0;
    expect(firstBudget).toBeLessThanOrEqual(200);
    expect(firstBudget).toBeGreaterThan(150);
    expect(secondBudget).toBeLessThan(firstBudget);
    expect(secondBudget).toBeGreaterThan(0);
  });

  test("gives up with a timeout error once the shared budget is spent", async () => {
    let calls = 0;
    const runner: TesseractRunner = async () => {
      calls += 1;
      await Bun.sleep(80);
      return { text: "   ", confidence: 0, weakWords: 0 };
    };
    const captureId = await seedCapture();
    const failure = makeService(runner, { timeoutMs: 60 }).extract(
      captureId,
      { x: 0.2, y: 0.8, width: 0.6, height: 0.1 },
      "eng",
    );
    await expect(failure).rejects.toMatchObject({ code: "OCR_TIMEOUT", status: 503 });
    expect(calls).toBe(1);
  });

  test("ignores a confident fragment when the block has two lines", async () => {
    const runner: TesseractRunner = async (_image, { psm }) => (
      psm === 7 ? { text: "me lip.", confidence: 96, weakWords: 0 } : { text: "Towel and robe upstairs.\nGo.", confidence: 55, weakWords: 0 }
    );
    const captureId = await seedCapture();
    const result = await makeService(runner).extract(captureId, { x: 0.1, y: 0.8, width: 0.8, height: 0.15 }, "eng");
    expect(result.text).toBe("Towel and robe upstairs.\nGo.");
    expect(result.psm).toBe(6);
  });

  test("keeps the block when a single-line pass drops most of the words", async () => {
    const runner: TesseractRunner = async (_image, { psm }) => (
      psm === 7 ? { text: "me lip.", confidence: 95, weakWords: 0 } : { text: "Coffee-shop boy is giving me lip. Hang on.", confidence: 70, weakWords: 0 }
    );
    const captureId = await seedCapture();
    const result = await makeService(runner).extract(captureId, { x: 0.1, y: 0.8, width: 0.8, height: 0.15 }, "eng");
    expect(result).toEqual({ text: "Coffee-shop boy is giving me lip. Hang on.", psm: 6, confidence: 70, weakWords: 0 });
  });

  test("prefers psm 7 for a confident single line", async () => {
    const runner: TesseractRunner = async (_image, { psm }) => (
      psm === 7 ? { text: "Isn't that swell?", confidence: 96, weakWords: 0 } : { text: "Isn t that swell", confidence: 70, weakWords: 0 }
    );
    const captureId = await seedCapture();
    const result = await makeService(runner).extract(captureId, { x: 0.2, y: 0.86, width: 0.6, height: 0.1 }, "eng");
    expect(result).toEqual({ text: "Isn't that swell?", psm: 7, confidence: 96, weakWords: 0 });
  });

  test("returns an empty reading when both modes see nothing", async () => {
    const runner: TesseractRunner = async () => ({ text: "   ", confidence: 0, weakWords: 0 });
    const captureId = await seedCapture();
    expect(await makeService(runner).extract(captureId, { x: 0.2, y: 0.8, width: 0.6, height: 0.1 }, "eng"))
      .toEqual({ text: "", psm: 6, confidence: 0, weakWords: 0 });
  });

  test("reports the weak-word count of the chosen reading", async () => {
    // A reading can hold a high mean confidence while individual words score
    // in the 40s; the interface needs that count, not the mean, to warn.
    const runner: TesseractRunner = async (_image, { psm, variant }) => {
      if (psm === 6 && variant === "strict") return { text: "", confidence: 0, weakWords: 0 };
      if (psm === 7) return { text: "", confidence: 0, weakWords: 0 };
      return { text: "..] wanna thank you for putting yourself", confidence: 87, weakWords: 2 };
    };
    const captureId = await seedCapture();
    const result = await makeService(runner).extract(captureId, { x: 0.2, y: 0.86, width: 0.6, height: 0.1 }, "eng");
    expect(result).toEqual({ text: "..] wanna thank you for putting yourself", psm: 6, confidence: 87, weakWords: 2 });
  });

  test("counts no weak words when the runner reports none", async () => {
    const runner: TesseractRunner = async () => ({ text: "in the crosshairs of this issue.", confidence: 93, weakWords: 0 });
    const captureId = await seedCapture();
    const result = await makeService(runner).extract(captureId, { x: 0.2, y: 0.86, width: 0.6, height: 0.1 }, "eng");
    expect(result.weakWords).toBe(0);
  });

  test("retries a single line on the loose mask when both blocks are empty", async () => {
    const seen: Array<{ psm: number; variant?: OcrVariant }> = [];
    const runner: TesseractRunner = async (_image, { psm, variant }) => {
      seen.push({ psm, variant });
      return psm === 7 && variant === "loose"
        ? { text: "Isn't that swell?", confidence: 88, weakWords: 0 }
        : { text: "", confidence: 0, weakWords: 0 };
    };
    const captureId = await seedCapture();
    const result = await makeService(runner).extract(captureId, { x: 0.2, y: 0.86, width: 0.6, height: 0.1 }, "eng");
    expect(result).toEqual({ text: "Isn't that swell?", psm: 7, confidence: 88, weakWords: 0 });
    expect(seen).toEqual([
      { psm: 6, variant: "strict" },
      { psm: 6, variant: "loose" },
      { psm: 7, variant: "strict" },
      { psm: 7, variant: "loose" },
    ]);
  });

  test("feeds each pass its own threshold variant of the crop", async () => {
    const faded = await sharp({
      create: { width: 16, height: 8, channels: 3, background: "#e6e6e6" },
    }).png().toBuffer();
    const image = new Uint8Array(await sharp({
      create: { width: 64, height: 32, channels: 3, background: "#101010" },
    }).composite([{ input: faded, left: 24, top: 12 }]).png().toBuffer());
    storage.objects.set("display.webp", { bytes: image, metadata: { contentType: "image/png" } });
    const captureId = await seedCapture("image", 64, 32);

    const masks: Partial<Record<OcrVariant, Buffer>> = {};
    const runner: TesseractRunner = async (prepared, { psm, variant }) => {
      if (psm === 6) masks[variant] = Buffer.from(prepared);
      return { text: "Towel and robe upstairs.\nGo.", confidence: 90, weakWords: 0 };
    };
    await makeService(runner).extract(captureId, { x: 0, y: 0, width: 1, height: 1 }, "eng");

    const sample = async (prepared: Buffer | undefined) => {
      if (!prepared) throw new Error("The runner did not receive a mask for this variant.");
      const { data, info } = await sharp(prepared).grayscale().raw().toBuffer({ resolveWithObject: true });
      return data[84 * info.width + 132];
    };
    // The faded block becomes background (255) under the strict threshold and
    // text (0) under the loose one, so swapped or duplicated buffers show up.
    expect(await sample(masks.strict)).toBe(255);
    expect(await sample(masks.loose)).toBe(0);
  });

  test("rejects text captures", async () => {
    const captureId = await seedCapture("text");
    const runner: TesseractRunner = async () => ({ text: "unused", confidence: 90, weakWords: 0 });
    const failure = makeService(runner).extract(captureId, { x: 0.2, y: 0.8, width: 0.6, height: 0.1 }, "eng");
    await expect(failure).rejects.toMatchObject({ code: "CAPTURE_IMAGE_NOT_FOUND", status: 404 });
  });

  test("rejects a crop smaller than the readable minimum", async () => {
    const captureId = await seedCapture();
    const runner: TesseractRunner = async () => ({ text: "unused", confidence: 90, weakWords: 0 });
    const failure = makeService(runner).extract(captureId, { x: 0.2, y: 0.8, width: 0.001, height: 0.02 }, "eng");
    await expect(failure).rejects.toBeInstanceOf(AppError);
    await expect(failure).rejects.toMatchObject({ code: "OCR_REGION_TOO_SMALL", status: 400 });
  });

  test("answers busy instead of queueing a second OCR process", async () => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let notifyStarted = () => {};
    const started = new Promise<void>((resolve) => { notifyStarted = resolve; });
    const runner: TesseractRunner = async () => {
      notifyStarted();
      await gate;
      return { text: "text", confidence: 90, weakWords: 0 };
    };
    const captureId = await seedCapture();
    const service = makeService(runner, { maxConcurrent: 1 });
    const region = { x: 0.2, y: 0.8, width: 0.6, height: 0.1 };
    const first = service.extract(captureId, region, "eng");
    await started;
    await expect(service.extract(captureId, region, "eng")).rejects.toMatchObject({ code: "OCR_BUSY", status: 503 });
    release();
    await first;
  });
});

describe("chooseBlockReading", () => {
  const reading = (text: string, confidence: number, variant: OcrVariant): OcrReading => ({
    text,
    confidence,
    weakWords: 0,
    psm: 6,
    variant,
  });

  test("prefers whichever reading produced text", () => {
    expect(chooseBlockReading(reading("", 0, "strict"), reading("Isn't that swell?", 60, "loose")).variant).toBe("loose");
    expect(chooseBlockReading(reading("Isn't that swell?", 60, "strict"), reading("", 0, "loose")).variant).toBe("strict");
  });

  test("discards a reading that lost words even when it is more confident", () => {
    // Verbatim fixture readings from the mixed-background benchmark frame,
    // where the loose threshold dropped the leading words.
    const full = reading("Wait until you marry the doctor,\nyou'll have your own Irish brood.", 95.7, "strict");
    const partial = reading("until you marry the doctor,\nhave your own Irish brood.", 96.2, "loose");
    expect(chooseBlockReading(full, partial)).toBe(full);
  });

  test("applies the same coverage guard to a partial strict reading", () => {
    const full = reading("Isn't that swell?", 50, "loose");
    const partial = reading("swell?", 90, "strict");
    expect(chooseBlockReading(partial, full)).toBe(full);
  });

  test("lets confidence decide between texts that cover the same ground", () => {
    const strict = reading("shelled out for the, uh,\npay-per-view here.", 88.6, "strict");
    const loose = reading("shelled out for the, uh,\npay-per-view here.", 72.3, "loose");
    expect(chooseBlockReading(strict, loose)).toBe(strict);
    const strongerLoose = reading("shelled out for the, uh,\npay-per-view here.", 88.6, "loose");
    expect(chooseBlockReading(reading("shelled out for the, uh,\npay-per-view here.", 72.3, "strict"), strongerLoose))
      .toBe(strongerLoose);
  });

  test("keeps the strict reading on an exact tie", () => {
    const strict = reading("Go.", 80, "strict");
    const loose = reading("Go.", 80, "loose");
    expect(chooseBlockReading(strict, loose)).toBe(strict);
  });

  test("does not let junk tokens buy a variant a tiny confidence win", () => {
    const strict = { ...reading("Our boy here's getting hitched.\nWhat?", 74.36, "strict"), weakWords: 3 };
    const loose = { ...reading("Our boy here's getting hitched.\nWhat?", 74.88, "loose"), weakWords: 4 };
    expect(chooseBlockReading(strict, loose)).toBe(strict);
  });
});

describe.skipIf(!tesseractAvailable)("OCR pipeline with the real Tesseract binary", () => {
  test("reads a cropped one-line subtitle", async () => {
    const svg = `<svg width="1280" height="720" xmlns="http://www.w3.org/2000/svg">
      <rect width="100%" height="100%" fill="#101010"/>
      <text x="640" y="670" font-family="DejaVu Sans" font-size="44" fill="#ffffff" text-anchor="middle">Isn't that swell?</text>
    </svg>`;
    const image = new Uint8Array(await sharp(Buffer.from(svg)).webp({ quality: 80 }).toBuffer());
    const captureId = await seedCapture("image", 1280, 720);
    storage.objects.set("display.webp", { bytes: image, metadata: { contentType: "image/webp" } });

    const result = await new OcrService({ repository: captures, storage }).extract(
      captureId,
      { x: 0.2, y: 0.86, width: 0.6, height: 0.1 },
      "eng",
    );
    expect(result.text).toBe("Isn't that swell?");
    expect(result.psm).toBe(7);
    expect(result.confidence).toBeGreaterThan(50);
  });

  test("reads both lines of a real subtitle capture with the default crop", async () => {
    const image = new Uint8Array(await Bun.file(new URL("../fixtures/contoh.jpeg", import.meta.url)).arrayBuffer());
    const captureId = await seedCapture("image", 1204, 540);
    storage.objects.set("display.webp", { bytes: image, metadata: { contentType: "image/jpeg" } });

    const result = await new OcrService({ repository: captures, storage }).extract(
      captureId,
      { x: 0.15, y: 0.84, width: 0.7, height: 0.13 },
      "eng",
    );
    expect(result.text).toContain("shelled out for the");
    expect(result.text).toContain("pay-per-view here.");
    expect(result.psm).toBe(6);
    expect(result.confidence).toBeGreaterThan(60);
  });

  test("reads a compressed video frame with eroded glyph edges", async () => {
    // Broadcast subtitle style: white fill over a fat black under-stroke, then
    // softened by a blur and lossy JPEG the way a screencapped frame arrives.
    // This is the class of frame where "have" once read back as "nave".
    const outline = (y: number, text: string) =>
      `<text x="640" y="${y}" font-family="DejaVu Sans" font-size="30" text-anchor="middle" fill="#000000" stroke="#000000" stroke-width="5">${text}</text>`;
    const fill = (y: number, text: string) =>
      `<text x="640" y="${y}" font-family="DejaVu Sans" font-size="30" text-anchor="middle" fill="#ffffff">${text}</text>`;
    const svg = `<svg width="1280" height="576" xmlns="http://www.w3.org/2000/svg">
      <rect width="100%" height="100%" fill="#171312"/>
      <circle cx="180" cy="300" r="120" fill="#3a3430"/>
      ${outline(486, "Wait until you marry the doctor,")}
      ${fill(486, "Wait until you marry the doctor,")}
      ${outline(522, "you'll have your own Irish brood.")}
      ${fill(522, "you'll have your own Irish brood.")}
    </svg>`;
    const image = new Uint8Array(
      await sharp(Buffer.from(svg), { density: 96 }).blur(0.4).jpeg({ quality: 75 }).toBuffer(),
    );
    const captureId = await seedCapture("image", 1280, 576);
    storage.objects.set("display.webp", { bytes: image, metadata: { contentType: "image/jpeg" } });

    const result = await new OcrService({ repository: captures, storage }).extract(
      captureId,
      { x: 0.05, y: 0.7, width: 0.9, height: 0.28 },
      "eng",
    );
    expect(result.text.toLowerCase()).toContain("you'll have your own irish brood");
    expect(result.text.toLowerCase()).not.toContain("nave");
  });

  test("reads the vendored-model fixture frame where the distro data once failed", async () => {
    // A real 1280x574 video capture whose subtitle reads "...I wanna thank
    // you for putting yourself / in the crosshairs of this issue." The
    // distro's fast data previously returned "[J wanna" and "crossnairs";
    // the vendored best model reads the frame correctly apart from the
    // leading ellipsis cluster, which is why weakWords must stay reported.
    const image = new Uint8Array(await Bun.file(new URL("../fixtures/crosshairs.webp", import.meta.url)).arrayBuffer());
    const captureId = await seedCapture("image", 1280, 574);
    storage.objects.set("display.webp", { bytes: image, metadata: { contentType: "image/webp" } });

    const result = await new OcrService({ repository: captures, storage }).extract(
      captureId,
      { x: 0.12, y: 0.79, width: 0.76, height: 0.19 },
      "eng",
    );
    expect(result.text).toContain("wanna");
    expect(result.text).toContain("thank you for putting yourself");
    expect(result.text.toLowerCase()).toContain("the crosshairs of this issue");
    expect(result.text).not.toContain("crossnairs");
    expect(result.psm).toBe(6);
    expect(result.confidence).toBeGreaterThan(60);
    expect(result.weakWords).toBeGreaterThan(0);
  });
});
