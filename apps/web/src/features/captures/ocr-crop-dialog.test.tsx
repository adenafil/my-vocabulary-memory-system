import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { extractCaptureText } from "@/features/captures/capture-api";
import { OcrCropDialog, type OcrApplyMode, type OcrDialogMode } from "./ocr-crop-dialog";

vi.mock("@/features/captures/capture-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/captures/capture-api")>();
  return { ...actual, extractCaptureText: vi.fn() };
});

const mockedExtract = vi.mocked(extractCaptureText);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderDialog(options: { existingContext?: string; mode?: OcrDialogMode; onOpenChange?: (open: boolean) => void; onApply?: (text: string, mode: OcrApplyMode) => void; onCopyPrompt?: (text: string) => Promise<boolean> } = {}) {
  return render(
    <OcrCropDialog
      open
      captureId="capture-1"
      imageUrl="https://cdn.example/display.webp"
      existingContext={options.existingContext ?? ""}
      mode={options.mode ?? "context"}
      onOpenChange={options.onOpenChange ?? (() => {})}
      onApply={options.onApply ?? (() => {})}
      {...(options.onCopyPrompt ? { onCopyPrompt: options.onCopyPrompt } : {})}
    />,
  );
}

async function extract(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: /^extract text$/i }));
}

describe("OCR crop dialog", () => {
  test("extracts the preset subtitle crop and fills an empty context", async () => {
    const user = userEvent.setup();
    const onApply = vi.fn();
    mockedExtract.mockResolvedValue({ text: "Isn't that swell?", psm: 7, confidence: 96, weakWords: 0 });
    renderDialog({ onApply });

    await extract(user);
    await waitFor(() => expect(mockedExtract).toHaveBeenCalledWith("capture-1", {
      x: 0.12,
      y: 0.79,
      width: 0.76,
      height: 0.19,
    }));

    expect(await screen.findByLabelText("Extracted subtitle text")).toHaveValue("Isn't that swell?");
    await user.click(screen.getByRole("button", { name: /fill context/i }));
    expect(onApply).toHaveBeenCalledWith("Isn't that swell?", "fill");
  });

  test("extracts the full image without using the crop box", async () => {
    const user = userEvent.setup();
    let resolveExtract!: (value: Awaited<ReturnType<typeof extractCaptureText>>) => void;
    mockedExtract.mockReturnValue(new Promise((resolve) => {
      resolveExtract = resolve;
    }));
    renderDialog();

    await user.click(screen.getByRole("button", { name: /extract full image/i }));

    await waitFor(() => expect(mockedExtract).toHaveBeenCalledWith("capture-1", {
      x: 0,
      y: 0,
      width: 1,
      height: 1,
    }));
    expect(screen.getByRole("group", { name: /subtitle crop selection/i })).toHaveStyle({
      left: "0%",
      top: "0%",
      width: "100%",
      height: "100%",
    });
    expect(screen.getByRole("button", { name: /reading full image/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /^extract text$/i })).toBeDisabled();

    resolveExtract({ text: "Text from the whole frame", psm: 6, confidence: 89, weakWords: 0 });
    expect(await screen.findByLabelText("Extracted subtitle text")).toHaveValue("Text from the whole frame");
  });

  test("offers replace and append when the field already has context", async () => {
    const user = userEvent.setup();
    const onApply = vi.fn();
    mockedExtract.mockResolvedValue({ text: "Go.", psm: 6, confidence: 92, weakWords: 0 });
    renderDialog({ existingContext: "Towel and robe upstairs.", onApply });

    await extract(user);
    expect(await screen.findByRole("button", { name: /replace context/i })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /append below/i }));
    expect(onApply).toHaveBeenCalledWith("Go.", "append");
  });

  test("lets the extracted text be corrected before applying", async () => {
    const user = userEvent.setup();
    const onApply = vi.fn();
    mockedExtract.mockResolvedValue({ text: "lsn't that swell?", psm: 7, confidence: 71, weakWords: 0 });
    renderDialog({ onApply });

    await extract(user);
    const textarea = await screen.findByLabelText("Extracted subtitle text");
    // userEvent.type is unreliable on a controlled textarea inside the Radix portal in jsdom.
    fireEvent.change(textarea, { target: { value: "Isn't that swell?" } });
    expect(textarea).toHaveValue("Isn't that swell?");
    await user.click(screen.getByRole("button", { name: /fill context/i }));
    expect(onApply).toHaveBeenCalledWith("Isn't that swell?", "fill");
  });

  test("warns when the OCR confidence is low", async () => {
    const user = userEvent.setup();
    mockedExtract.mockResolvedValue({ text: "some words", psm: 6, confidence: 42, weakWords: 2 });
    renderDialog();

    await extract(user);
    expect(await screen.findByText(/low confidence \(42%, 2 words read poorly\)/i)).toBeInTheDocument();
  });

  test("flags weak words even when the mean confidence is high", async () => {
    const user = userEvent.setup();
    mockedExtract.mockResolvedValue({ text: "..] wanna thank you for putting yourself", psm: 6, confidence: 87, weakWords: 3 });
    renderDialog();

    await extract(user);
    expect(await screen.findByText(/3 words read poorly\. check them before applying/i)).toBeInTheDocument();
  });

  test("names a single weak word in the singular", async () => {
    const user = userEvent.setup();
    mockedExtract.mockResolvedValue({ text: "in the crosshairs of this issue.", psm: 6, confidence: 91, weakWords: 1 });
    renderDialog();

    await extract(user);
    expect(await screen.findByText(/1 word read poorly\. check them before applying/i)).toBeInTheDocument();
  });

  test("explains an empty reading instead of offering to fill", async () => {
    const user = userEvent.setup();
    mockedExtract.mockResolvedValue({ text: "", psm: 6, confidence: 0, weakWords: 0 });
    renderDialog();

    await extract(user);
    expect(await screen.findByText(/no text found in that area/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /fill context/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /adjust crop/i })).toBeInTheDocument();
  });

  test("shows the server error when extraction is busy", async () => {
    const user = userEvent.setup();
    mockedExtract.mockRejectedValue(new Error("Text extraction is busy. Try again in a moment."));
    renderDialog();

    await extract(user);
    expect(await screen.findByRole("alert")).toHaveTextContent(/text extraction is busy/i);
  });

  test("copies the OCR prompt without offering context actions", async () => {
    const user = userEvent.setup();
    const onCopyPrompt = vi.fn().mockResolvedValue(true);
    const onOpenChange = vi.fn();
    mockedExtract.mockResolvedValue({ text: "Isn't that swell?", psm: 7, confidence: 96, weakWords: 0 });
    renderDialog({ mode: "prompt", onCopyPrompt, onOpenChange });

    await extract(user);
    expect(await screen.findByLabelText("Extracted subtitle text")).toHaveValue("Isn't that swell?");
    expect(screen.queryByRole("button", { name: /fill context/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /append below/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /copy ai prompt/i }));
    await waitFor(() => expect(onCopyPrompt).toHaveBeenCalledWith("Isn't that swell?"));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  test("keeps the OCR prompt open when copying fails", async () => {
    const user = userEvent.setup();
    const onCopyPrompt = vi.fn().mockResolvedValue(false);
    const onOpenChange = vi.fn();
    mockedExtract.mockResolvedValue({ text: "Go.", psm: 6, confidence: 92, weakWords: 0 });
    renderDialog({ mode: "prompt", onCopyPrompt, onOpenChange });

    await extract(user);
    await user.click(await screen.findByRole("button", { name: /copy ai prompt/i }));
    await waitFor(() => expect(onCopyPrompt).toHaveBeenCalledWith("Go."));
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(screen.getByLabelText("Extracted subtitle text")).toHaveValue("Go.");
  });
});
