import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createSession, createUploadBatch } from "@/features/sessions/session-api";
import { getDocument } from "pdfjs-dist";
import { uploadCapture } from "./capture-api";
import { PdfImportPanel } from "./pdf-import-panel";

vi.mock("pdfjs-dist/build/pdf.worker.min.mjs?url", () => ({ default: "pdf.worker.min.mjs" }));

vi.mock("pdfjs-dist", () => {
  const line = (str: string, y: number) => ({ str, dir: "ltr", transform: [12, 0, 0, 12, 72, y], width: 60, height: 12, fontName: "f", hasEOL: true });
  const page = (pageNumber: number) => ({
    getViewport: ({ scale }: { scale: number }) => ({
      width: 612 * scale,
      height: 792 * scale,
      transform: [scale, 0, 0, -scale, 0, 792 * scale],
    }),
    render: vi.fn(() => ({ promise: Promise.resolve() })),
    getTextContent: async () => ({ items: [line(pageNumber === 1 ? "First page" : "Second page", 720)] }),
    cleanup: vi.fn(),
  });
  const doc = {
    numPages: 2,
    getMetadata: async () => ({ info: { Title: "Annual Report" } }),
    getPage: async (pageNumber: number) => page(pageNumber),
  };
  return {
    GlobalWorkerOptions: { workerSrc: "" },
    getDocument: vi.fn(() => ({ promise: Promise.resolve(doc), destroy: vi.fn(async () => {}) })),
  };
});

vi.mock("@/features/sessions/session-api", () => ({
  createSession: vi.fn(),
  createUploadBatch: vi.fn(),
}));

vi.mock("@/features/sessions/session-combobox", () => ({
  SessionCombobox: ({ onChange }: { onChange: (value: string | null) => void }) => (
    <button type="button" onClick={() => onChange("existing-session")}>Choose existing session</button>
  ),
}));

vi.mock("./capture-api", () => ({
  uploadCapture: vi.fn(),
}));

function renderPanel({ captureSessionId = null, onClose = vi.fn(), sourcePicker }: { captureSessionId?: string | null; onClose?: () => void; sourcePicker?: ReactNode } = {}) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PdfImportPanel captureSessionId={captureSessionId} onClose={onClose} sourcePicker={sourcePicker} />
    </QueryClientProvider>,
  );
  return { onClose };
}

async function choosePdf(user: ReturnType<typeof userEvent.setup>) {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  expect(input).not.toBeNull();
  const file = new File(["%PDF-fake"], "annual-report.pdf", { type: "application/pdf" });
  await user.upload(input!, file);
  expect(await screen.findByText("Annual Report")).toBeInTheDocument();
  expect(await screen.findByText(/2 pages · 9 B/)).toBeInTheDocument();
}

beforeEach(() => {
  vi.mocked(createSession).mockResolvedValue({ session: { id: "new-session" } } as never);
  vi.mocked(createUploadBatch).mockResolvedValue({ batch: { id: "batch-1" } } as never);
  vi.mocked(uploadCapture).mockResolvedValue({ capture: { id: "cap-1" }, duplicate: false } as never);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    fillStyle: "",
    fillRect: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  HTMLCanvasElement.prototype.toBlob = function (callback: BlobCallback) {
    callback(new Blob(["png"], { type: "image/png" }));
  };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("PdfImportPanel", () => {
  test("creates a document-named Session and uploads the selected page with its text layer", async () => {
    const user = userEvent.setup();
    const { onClose } = renderPanel();
    await choosePdf(user);

    expect(document.querySelector<HTMLInputElement>("#pdf-session-name")).toHaveValue("Annual Report");
    expect(screen.getByText(/all 2 pages/i)).toBeInTheDocument();
    // Scanned pages need the wasm decoders and companion assets; the dialog
    // must hand pdf.js the versioned same-origin URLs for all of them.
    expect(vi.mocked(getDocument)).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.any(Uint8Array),
      wasmUrl: expect.stringMatching(/^\/pdfjs-assets\/.+\/wasm\/$/),
      cMapUrl: expect.stringMatching(/^\/pdfjs-assets\/.+\/cmaps\/$/),
      cMapPacked: true,
      standardFontDataUrl: expect.stringMatching(/^\/pdfjs-assets\/.+\/standard_fonts\/$/),
      iccUrl: expect.stringMatching(/^\/pdfjs-assets\/.+\/iccs\/$/),
    }));

    await user.type(screen.getByLabelText(/^pages$/i), "2");
    expect(screen.getByText("1 of 2 pages selected")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /import 1 page/i }));

    await waitFor(() => expect(vi.mocked(uploadCapture)).toHaveBeenCalledTimes(1));
    expect(vi.mocked(createSession)).toHaveBeenCalledWith(expect.objectContaining({
      name: "Annual Report",
      sourceType: "PDF",
      sourceTitle: "Annual Report",
    }));
    expect(vi.mocked(createUploadBatch)).toHaveBeenCalledWith(1, "new-session");
    const [file, batch, pdf] = vi.mocked(uploadCapture).mock.calls[0]!;
    expect(file).toBeInstanceOf(File);
    expect((file as File).name).toBe("page-2.png");
    expect(batch).toEqual({ id: "batch-1", position: 0 });
    expect(pdf).toMatchObject({
      pageNumber: 2,
      pageCount: 2,
      documentName: "Annual Report",
      pageText: "Second page",
    });
    expect(pdf?.textSpans).toHaveLength(1);
    expect(pdf?.textSpans[0]).toMatchObject({ text: "Second page" });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  test("blocks out-of-range page selections", async () => {
    const user = userEvent.setup();
    renderPanel();
    await choosePdf(user);

    await user.type(screen.getByLabelText(/^pages$/i), "9");

    expect(screen.getByRole("alert")).toHaveTextContent(/between 1 and 2/);
    expect(screen.getByRole("button", { name: /import pdf/i })).toBeDisabled();
    expect(vi.mocked(uploadCapture)).not.toHaveBeenCalled();
  });

  test("saves pages to the viewed Session and hides the source picker while importing", async () => {
    const user = userEvent.setup();
    let finishFirstPage: (value: never) => void = () => {};
    vi.mocked(uploadCapture).mockImplementationOnce(() => new Promise(resolve => {
      finishFirstPage = resolve as (value: never) => void;
    }) as never);
    const { onClose } = renderPanel({
      captureSessionId: "session-1",
      sourcePicker: <p>Source picker</p>,
    });
    await choosePdf(user);

    expect(screen.getByText(/pages will be saved to the session you are viewing/i)).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: /new session/i })).not.toBeInTheDocument();
    expect(screen.getByText("Source picker")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /import 2 pages/i }));

    expect(screen.queryByText("Source picker")).not.toBeInTheDocument();
    await waitFor(() => expect(vi.mocked(uploadCapture)).toHaveBeenCalledTimes(1));
    finishFirstPage({ capture: { id: "cap-1" }, duplicate: false } as never);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(vi.mocked(createUploadBatch)).toHaveBeenCalledWith(2, "session-1");
    expect(vi.mocked(createSession)).not.toHaveBeenCalled();
  });
});
