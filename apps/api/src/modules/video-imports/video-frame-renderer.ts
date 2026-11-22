import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import {
  escapePango,
  subtitleCharactersPerLine,
  wrapSubtitleText,
} from "./video-subtitle";

export type RenderedVideoFrame = {
  bytes: Uint8Array;
  mimeType: "image/webp";
  width: number;
  height: number;
};

export type RenderVideoFrameOptions = {
  subtitleText?: string | null;
  fontPath?: string | null;
  fontFamily?: string;
  fontWeight?: string;
  maximumDimension?: number;
  quality?: number;
  subtitleFontSize?: number;
  wrapCharacters?: number;
  maxLines?: number;
  bottomMargin?: number;
};

const BUNDLED_FONT_PATH = fileURLToPath(
  new URL("../../../assets/fonts/Roboto-Variable.ttf", import.meta.url),
);
const FALLBACK_FONT_PATH = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf";
const DEFAULT_FONT_FAMILY = "Roboto";
/**
 * Roboto variable ships Thin (100) through Black (900). Pango picks the
 * nearest named instance, so 650 lands on SemiBold (600).
 */
const DEFAULT_FONT_WEIGHT = "600";
const DEFAULT_BOTTOM_MARGIN = 28;
/**
 * The burned caption uses 82% of the frame width, leaving a 9% safe area on
 * each side. Its wrap budget is derived from this width instead of a fixed
 * column count.
 */
const SUBTITLE_WIDTH_RATIO = 0.82;

/**
 * Longest side to keep for a still rendered from a YouTube quality cap. `res`
 * is the short side, so 480p becomes 854px and 720p becomes 1280px for 16:9.
 */
export function frameMaximumDimension(videoHeight: number | null | undefined): number {
  return videoHeight && videoHeight > 0 ? Math.ceil((videoHeight * 16) / 9) : 1_280;
}

export async function renderVideoFrame(
  png: Uint8Array,
  options: RenderVideoFrameOptions = {},
): Promise<RenderedVideoFrame> {
  const maximumDimension = options.maximumDimension ?? 1_280;
  const quality = options.quality ?? 80;
  const base = await sharp(png, {
    failOn: "warning",
    limitInputPixels: 40_000_000,
    animated: false,
  })
    .resize({
      width: maximumDimension,
      height: maximumDimension,
      fit: "inside",
      withoutEnlargement: true,
    })
    .png()
    .toBuffer({ resolveWithObject: true });

  let pipeline = sharp(base.data);
  const subtitleText = options.subtitleText?.trim();
  if (subtitleText) {
    const overlay = await renderSubtitleOverlay(subtitleText, base.info.width, options);
    if (overlay) {
      const left = Math.max(0, Math.round((base.info.width - overlay.width) / 2));
      const top = Math.max(
        0,
        base.info.height - overlay.height - (options.bottomMargin ?? DEFAULT_BOTTOM_MARGIN),
      );
      pipeline = pipeline.composite([{ input: overlay.data, left, top }]);
    }
  }

  const output = await pipeline
    .webp({ quality, effort: 4 })
    .toBuffer({ resolveWithObject: true });

  return {
    bytes: new Uint8Array(output.data),
    mimeType: "image/webp",
    width: output.info.width,
    height: output.info.height,
  };
}

async function renderSubtitleOverlay(
  text: string,
  frameWidth: number,
  options: RenderVideoFrameOptions,
): Promise<{ data: Buffer; width: number; height: number } | null> {
  const scale = Math.min(1, frameWidth / 1_280);
  const fontSize = Math.max(20, Math.round((options.subtitleFontSize ?? 34) * scale));
  const textWidth = Math.max(320, Math.round(frameWidth * SUBTITLE_WIDTH_RATIO));
  const wrapCharacters = options.wrapCharacters
    ?? subtitleCharactersPerLine(textWidth, fontSize);
  const lines = wrapSubtitleText(text, wrapCharacters, options.maxLines ?? 3);
  if (lines.length === 0) return null;

  const fontFamily = options.fontFamily ?? DEFAULT_FONT_FAMILY;
  const fontWeight = options.fontWeight ?? DEFAULT_FONT_WEIGHT;
  const fontPath = options.fontPath
    ?? Bun.env.VIDEO_FONT_PATH
    ?? defaultFontPath();
  const markup = `<span foreground="#ffffff" weight="${fontWeight}">${escapePango(lines.join("\n"))}</span>`;

  let textImage: { data: Buffer; info: { width: number; height: number } };
  try {
    textImage = await renderText(markup, fontFamily, fontSize, textWidth, fontPath);
  } catch (error) {
    if (!fontPath || !existsSync(fontPath)) throw error;
    // A missing or unreadable bundled font should not stop the backfill; fall
    // back to the font family installed on the host.
    textImage = await renderText(markup, fontFamily, fontSize, textWidth, null);
  }

  const trimmed = await sharp(textImage.data)
    .trim({ threshold: 1 })
    .png()
    .toBuffer({ resolveWithObject: true });

  // A thin outline keeps the subtitle readable on bright scenes without the
  // hard rectangle edge a background box leaves behind.
  return addOutline(trimmed, Math.max(1, Math.round(fontSize * 0.07)));
}

async function addOutline(
  textImage: { data: Buffer; info: { width: number; height: number } },
  radius: number,
): Promise<{ data: Buffer; width: number; height: number }> {
  const pad = radius + 2;
  const padded = await sharp(textImage.data)
    .extend({
      top: pad,
      bottom: pad,
      left: pad,
      right: pad,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toBuffer({ resolveWithObject: true });

  const width = padded.info.width;
  const height = padded.info.height;
  const alpha = await sharp(padded.data)
    .ensureAlpha()
    .extractChannel("alpha")
    .toBuffer();
  const silhouette = await sharp({
    create: { width, height, channels: 3, background: { r: 0, g: 0, b: 0 } },
  })
    .joinChannel(alpha)
    .png()
    .toBuffer();

  const offsets: Array<[number, number]> = [];
  for (const [dx, dy] of [
    [-radius, 0],
    [radius, 0],
    [0, -radius],
    [0, radius],
    [-radius, -radius],
    [radius, -radius],
    [-radius, radius],
    [radius, radius],
    [0, 0],
  ] as Array<[number, number]>) {
    offsets.push([dx, dy]);
  }

  const layers = await Promise.all(offsets.map(async ([dx, dy]) => ({
    input: await shift(silhouette, width, height, dx, dy),
    left: 0,
    top: 0,
  })));

  const outline = await sharp({
    create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite(layers)
    .png()
    .toBuffer();

  const composed = await sharp(outline)
    .composite([{ input: padded.data }])
    .png()
    .toBuffer({ resolveWithObject: true });
  return {
    data: composed.data,
    width: composed.info.width,
    height: composed.info.height,
  };
}

async function shift(
  image: Buffer,
  width: number,
  height: number,
  dx: number,
  dy: number,
): Promise<Buffer> {
  const left = Math.max(0, dx);
  const top = Math.max(0, dy);
  const cropLeft = Math.max(0, -dx);
  const cropTop = Math.max(0, -dy);
  const cropWidth = width - Math.abs(dx);
  const cropHeight = height - Math.abs(dy);
  return sharp(image)
    .extract({ left: cropLeft, top: cropTop, width: cropWidth, height: cropHeight })
    .extend({
      left,
      top,
      right: width - left - cropWidth,
      bottom: height - top - cropHeight,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toBuffer();
}

function defaultFontPath(): string {
  if (existsSync(BUNDLED_FONT_PATH)) return BUNDLED_FONT_PATH;
  return FALLBACK_FONT_PATH;
}

async function renderText(
  markup: string,
  fontFamily: string,
  fontSize: number,
  width: number,
  fontPath: string | null,
): Promise<{ data: Buffer; info: { width: number; height: number } }> {
  const textOptions: {
    text: string;
    font: string;
    width: number;
    align: "center";
    rgba: boolean;
    spacing: number;
    fontfile?: string;
  } = {
    text: markup,
    font: `${fontFamily} ${fontSize}`,
    width,
    align: "center",
    rgba: true,
    spacing: 6,
  };
  if (fontPath) textOptions.fontfile = fontPath;
  return sharp({ text: textOptions }).png().toBuffer({ resolveWithObject: true });
}
