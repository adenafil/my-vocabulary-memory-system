import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { VideoImport } from "@/types/api";
import { VideoImportDialog } from "./video-import-dialog";

const {
  runPhoneImportMock,
  openLocalVideoMock,
  probeLocalVideoMock,
  getRemoteImportMock,
  cancelRemoteImportMock,
} = vi.hoisted(() => ({
  runPhoneImportMock: vi.fn(),
  openLocalVideoMock: vi.fn(),
  probeLocalVideoMock: vi.fn(),
  getRemoteImportMock: vi.fn(),
  cancelRemoteImportMock: vi.fn(),
}));

vi.mock("./video-import-api", () => ({
  cancelVideoImport: vi.fn(),
  createVideoImport: vi.fn(),
  createYouTubeImport: vi.fn(),
  inspectVideo: vi.fn(),
  inspectYouTube: vi.fn(),
  listVideoFiles: vi.fn(async () => ({ files: [] })),
  listVideoImports: vi.fn(async () => ({ imports: [] })),
  retryVideoImport: vi.fn(),
  runVideoImport: vi.fn(),
}));

vi.mock("./phone/phone-import-runner", () => ({
  runPhoneImport: runPhoneImportMock,
  defaultDeviceName: () => "Android PWA",
  newClientRequestIdFor: vi.fn(async () => "a".repeat(32)),
}));

vi.mock("./phone/embedded-subtitles", () => ({
  listEmbeddedTracks: vi.fn(),
  extractEmbeddedSrt: vi.fn(),
  disposeSubtitleEngine: vi.fn(async () => undefined),
}));

vi.mock("./phone/frame-extractor", () => ({
  openLocalVideo: openLocalVideoMock,
  probeLocalVideo: probeLocalVideoMock,
  captureLocalFrame: vi.fn(async () => new Blob(["webp"], { type: "image/webp" })),
  closeLocalVideo: vi.fn(),
}));

vi.mock("./phone/phone-import-api", () => ({
  getRemoteImport: getRemoteImportMock,
  cancelRemoteImport: cancelRemoteImportMock,
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", MockResizeObserver);

if (!HTMLElement.prototype.hasPointerCapture) {
  HTMLElement.prototype.hasPointerCapture = () => false;
  HTMLElement.prototype.setPointerCapture = () => {};
  HTMLElement.prototype.releasePointerCapture = () => {};
}
if (!HTMLElement.prototype.scrollIntoView) HTMLElement.prototype.scrollIntoView = () => {};

// jsdom's Blob still lacks the standard text() helper.
if (typeof Blob.prototype.text !== "function") {
  Object.defineProperty(Blob.prototype, "text", {
    configurable: true,
    value(this: Blob) {
      return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ""));
        reader.onerror = () => reject(reader.error);
        reader.readAsText(this);
      });
    },
  });
}

const processingImport: VideoImport = {
  id: "phone-import-1",
  captureSessionId: "session-1",
  uploadBatchId: null,
  sourceKind: "device_remote",
  sourceFilename: "film.mkv",
  sourceSizeBytes: 5,
  sourceTitle: "film",
  sourceUrl: null,
  sourceVideoId: null,
  sourceChannel: null,
  sourceDurationMs: null,
  videoHeight: null,
  downloadedAt: null,
  subtitleSource: "upload",
  subtitleTrackIndex: null,
  subtitleLanguage: null,
  subtitleFilename: "film.srt",
  subtitleOrigin: null,
  subtitleTranslated: false,
  status: "processing",
  totalCues: 1,
  processedCues: 0,
  failedCues: 0,
  skippedCues: 0,
  offsetMs: 0,
  burnSubtitle: true,
  captureFrames: true,
  errorMessage: null,
  createdAt: "2026-11-01T00:00:00.000Z",
  updatedAt: "2026-11-01T00:00:00.000Z",
  startedAt: null,
  completedAt: null,
  sourceDeletedAt: null,
  runRequestedAt: null,
  sessionName: null,
};

function renderWithClient(element: ReactNode) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>{element}</MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  getRemoteImportMock.mockRejectedValue(new Error("not found"));
  openLocalVideoMock.mockResolvedValue({
    element: document.createElement("video"),
    objectUrl: "blob:test",
    durationMs: 120_000,
    width: 1_280,
    height: 720,
  });
  probeLocalVideoMock.mockResolvedValue(undefined);
  cancelRemoteImportMock.mockResolvedValue({ import: processingImport });
  runPhoneImportMock.mockImplementation((options: { onProgress?: (progress: unknown) => void }) => {
    options.onProgress?.({
      phase: "processing",
      import: processingImport,
      processed: 0,
      total: 1,
      failed: 0,
      message: "",
    });
    return new Promise(() => undefined);
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("video import phone source", () => {
  test("asks before closing the sheet while a phone import is running", async () => {
    const user = userEvent.setup();
    renderWithClient(<VideoImportDialog captureSessionId="session-1" />);

    await user.click(screen.getByRole("button", { name: /^import$/i }));
    await user.click(screen.getByRole("radio", { name: /from this device/i }));

    await user.upload(screen.getByLabelText("Film"), new File(["film"], "film.mkv", { type: "video/x-matroska" }));
    expect(await screen.findByText(/this device can decode the film/i)).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: /srt file/i }));
    const srt = "1\n00:00:01,000 --> 00:00:02,000\nHello\n";
    await user.upload(screen.getByLabelText("SRT file"), new File([srt], "film.srt", { type: "application/x-subrip" }));
    expect(await screen.findByText("1 cue")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /start import/i }));
    expect(await screen.findByRole("progressbar", { name: /phone import progress/i })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^close$/i }));
    expect(await screen.findByText(/stop this import\?/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /keep importing/i }));
    expect(screen.queryByText(/stop this import\?/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /cancel import/i })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^close$/i }));
    await user.click(await screen.findByRole("button", { name: /^stop import$/i }));

    expect(cancelRemoteImportMock).toHaveBeenCalledWith("phone-import-1", false);
  });
});
