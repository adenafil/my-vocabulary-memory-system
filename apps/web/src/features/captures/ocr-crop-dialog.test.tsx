import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { extractCaptureText } from "@/features/captures/capture-api";
import { OcrCropDialog, type OcrApplyMode } from "./ocr-crop-dialog";

vi.mock("@/features/captures/capture-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/captures/capture-api")>();
  return { ...actual, extractCaptureText: vi.fn() };
});

const mockedExtract = vi.mocked(extractCaptureText);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderDialog(options: { existingContext?: string; onOpenChange?: (open: boolean) => void; onApply?: (text: string, mode: OcrApplyMode) => void } = {}) {
  return render(
    <OcrCropDialog
      open
      captureId="capture-1"
      imageUrl="https://cdn.example/display.webp"
      existingContext={options.existingContext ?? ""}
      onOpenChange={options.onOpenChange ?? (() => {})}
      onApply={options.onApply ?? (() => {})}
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
    mockedExtract.mockResolvedValue({ text: "Isn't that swell?", psm: 7, confidence: 96 });
    renderDialog({ onApply });

    await extract(user);
    await waitFor(() => expect(mockedExtract).toHaveBeenCalledWith("capture-1", {
      x: 0.15,
      y: 0.84,
      width: 0.7,
      height: 0.13,
    }));

    expect(await screen.findByLabelText("Extracted subtitle text")).toHaveValue("Isn't that swell?");
    await user.click(screen.getByRole("button", { name: /fill context/i }));
    expect(onApply).toHaveBeenCalledWith("Isn't that swell?", "fill");
  });

  test("offers replace and append when the field already has context", async () => {
    const user = userEvent.setup();
    const onApply = vi.fn();
    mockedExtract.mockResolvedValue({ text: "Go.", psm: 6, confidence: 92 });
    renderDialog({ existingContext: "Towel and robe upstairs.", onApply });

    await extract(user);
    expect(await screen.findByRole("button", { name: /replace context/i })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /append below/i }));
    expect(onApply).toHaveBeenCalledWith("Go.", "append");
  });

  test("lets the extracted text be corrected before applying", async () => {
    const user = userEvent.setup();
    const onApply = vi.fn();
    mockedExtract.mockResolvedValue({ text: "lsn't that swell?", psm: 7, confidence: 71 });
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
    mockedExtract.mockResolvedValue({ text: "some words", psm: 6, confidence: 42 });
    renderDialog();

    await extract(user);
    expect(await screen.findByText(/low confidence \(42%\)/i)).toBeInTheDocument();
  });

  test("explains an empty reading instead of offering to fill", async () => {
    const user = userEvent.setup();
    mockedExtract.mockResolvedValue({ text: "", psm: 6, confidence: 0 });
    renderDialog();

    await extract(user);
    expect(await screen.findByText(/no text found in that crop/i)).toBeInTheDocument();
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
});
