import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { VideoImport, VideoSubtitleTrack } from "@/types/api";
import { PhoneImportPanel } from "./phone-import-panel";
import { savePhoneImportState } from "./phone-import-state";

const {
  runPhoneImportMock,
  openLocalVideoMock,
  probeLocalVideoMock,
  openLocalFrameSourceMock,
  captureFrameMock,
  closeFrameSourceMock,
  listEmbeddedTracksMock,
  extractEmbeddedSrtMock,
  extractEmbeddedSrtsMock,
  getRemoteImportMock,
  listRemoteCuesMock,
} = vi.hoisted(() => ({
  runPhoneImportMock: vi.fn(),
  openLocalVideoMock: vi.fn(),
  probeLocalVideoMock: vi.fn(),
  openLocalFrameSourceMock: vi.fn(),
  captureFrameMock: vi.fn(),
  closeFrameSourceMock: vi.fn(),
  listEmbeddedTracksMock: vi.fn(),
  extractEmbeddedSrtMock: vi.fn(),
  extractEmbeddedSrtsMock: vi.fn(),
  getRemoteImportMock: vi.fn(),
  listRemoteCuesMock: vi.fn(),
}));

vi.mock("./phone-import-runner", () => ({
  runPhoneImport: runPhoneImportMock,
  defaultDeviceName: () => "Android PWA",
  newClientRequestIdFor: vi.fn(async () => "a".repeat(32)),
}));

vi.mock("./embedded-subtitles", () => ({
  listEmbeddedTracks: listEmbeddedTracksMock,
  extractEmbeddedSrt: extractEmbeddedSrtMock,
  extractEmbeddedSrts: extractEmbeddedSrtsMock,
  disposeSubtitleEngine: vi.fn(async () => undefined),
}));

vi.mock("./frame-extractor", () => ({
  openLocalVideo: openLocalVideoMock,
  probeLocalVideo: probeLocalVideoMock,
  openLocalFrameSource: openLocalFrameSourceMock,
  closeLocalVideo: vi.fn(),
}));

vi.mock("./phone-import-api", () => ({
  getRemoteImport: getRemoteImportMock,
  listRemoteCues: listRemoteCuesMock,
  cancelRemoteImport: vi.fn(async () => ({ import: {} })),
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

vi.mock("@/features/sessions/session-combobox", () => ({
  SessionCombobox: () => <div data-testid="session-combobox" />,
}));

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

const track: VideoSubtitleTrack = {
  index: 2,
  codec: "subrip",
  language: "eng",
  title: "English",
  textBased: true,
  forced: false,
  default: true,
};

const completedImport: VideoImport = {
  id: "import-1",
  captureSessionId: null,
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
  status: "completed",
  totalCues: 1,
  processedCues: 1,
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

const srt = "1\n00:00:01,000 --> 00:00:02,000\nHello\n\n2\n00:00:03,000 --> 00:00:04,000\nWorld\n";

function renderWithClient(element: ReactNode) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>{element}</MemoryRouter>
    </QueryClientProvider>,
  );
}

async function openDialog() {
  const user = userEvent.setup();
  renderWithClient(<PhoneImportPanel onClose={() => undefined} />);
  return user;
}

async function chooseFilm(user: ReturnType<typeof userEvent.setup>) {
  const file = new File(["film"], "film.mkv", { type: "video/x-matroska" });
  await user.upload(screen.getByLabelText("Film"), file);
  await screen.findByText(/this device can decode the film/i);
  return file;
}

beforeEach(() => {
  window.localStorage.clear();
  openLocalVideoMock.mockResolvedValue({
    element: document.createElement("video"),
    objectUrl: "blob:test",
    durationMs: 120_000,
    width: 1_280,
    height: 720,
  });
  probeLocalVideoMock.mockResolvedValue(undefined);
  captureFrameMock.mockReset();
  captureFrameMock.mockResolvedValue(new Blob(["webp"], { type: "image/webp" }));
  closeFrameSourceMock.mockReset();
  openLocalFrameSourceMock.mockReset();
  openLocalFrameSourceMock.mockResolvedValue({
    capture: captureFrameMock,
    close: closeFrameSourceMock,
  });
  listEmbeddedTracksMock.mockResolvedValue([track]);
  extractEmbeddedSrtMock.mockResolvedValue({
    text: "1\n00:00:01,000 --> 00:00:02,000\nHello\n",
    filename: "film.srt",
  });
  getRemoteImportMock.mockRejectedValue(new Error("not found"));
  listRemoteCuesMock.mockReset();
  listRemoteCuesMock.mockResolvedValue({ cues: [], nextPosition: null });
  runPhoneImportMock.mockImplementation(async (options: {
    onProgress?: (progress: unknown) => void;
  }) => {
    options.onProgress?.({
      phase: "completed",
      import: completedImport,
      processed: 1,
      total: 1,
      failed: 0,
      message: "",
    });
    return completedImport;
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("phone import panel", () => {
  test("keeps the film local and imports an external SRT", async () => {
    const user = await openDialog();

    expect(screen.getByText(/33 MB once/i)).toBeInTheDocument();
    await chooseFilm(user);

    expect(screen.getByText("Stays on this device")).toBeInTheDocument();
    expect(screen.getByText("1280 × 720")).toBeInTheDocument();
    expect(screen.getByText(/read directly from this device/i)).toBeInTheDocument();
    expect(screen.queryByText(/33 MB once/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: /SRT file/i }));
    await user.upload(screen.getByLabelText("SRT file"), new File([srt], "film.srt", { type: "application/x-subrip" }));
    expect(await screen.findByText("2 cues")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /start import/i }));

    await waitFor(() => expect(runPhoneImportMock).toHaveBeenCalledTimes(1));
    const options = runPhoneImportMock.mock.calls[0][0] as {
      plan: { file: File; srtFilename: string; burnSubtitle: boolean; deviceName: string };
    };
    expect(options.plan.file.name).toBe("film.mkv");
    expect(options.plan).toMatchObject({
      srtFilename: "film.srt",
      burnSubtitle: true,
      deviceName: "Android PWA",
    });
    expect(await screen.findByText(/import complete/i)).toBeInTheDocument();
    expect(toast.success).toHaveBeenCalled();
  });

  test("shows local preparation status before the first frame is uploaded", async () => {
    const user = await openDialog();
    await chooseFilm(user);
    await user.click(screen.getByRole("radio", { name: /SRT file/i }));
    await user.upload(screen.getByLabelText("SRT file"), new File([srt], "film.srt", { type: "application/x-subrip" }));
    expect(await screen.findByText("2 cues")).toBeInTheDocument();

    let resolveRun!: (value: VideoImport) => void;
    runPhoneImportMock.mockImplementationOnce((options: {
      onProgress?: (progress: unknown) => void;
    }) => {
      options.onProgress?.({
        phase: "preparing",
        import: { ...completedImport, status: "processing", totalCues: 2, processedCues: 0 },
        processed: 0,
        total: 2,
        failed: 0,
        message: "",
      });
      return new Promise<VideoImport>((resolve) => {
        resolveRun = resolve;
      });
    });

    await user.click(screen.getByRole("button", { name: /start import/i }));

    expect(await screen.findByText("Preparing frames on this device…")).toBeInTheDocument();
    expect(screen.queryByText(/Starting on the server/i)).not.toBeInTheDocument();

    resolveRun(completedImport);
    expect(await screen.findByText(/import complete/i)).toBeInTheDocument();
  });

  test("opens a decoded frame source from the SRT plan and closes it after the run", async () => {
    const user = await openDialog();
    await chooseFilm(user);
    await user.click(screen.getByRole("radio", { name: /SRT file/i }));
    await user.upload(screen.getByLabelText("SRT file"), new File([srt], "film.srt", { type: "application/x-subrip" }));
    expect(await screen.findByText("2 cues")).toBeInTheDocument();

    runPhoneImportMock.mockImplementationOnce(async (options: {
      captureFrame: (timeMs: number, endMs: number) => Promise<Blob>;
      onProgress?: (progress: unknown) => void;
    }) => {
      await options.captureFrame(1_400, 2_000);
      await options.captureFrame(3_400, 4_000);
      options.onProgress?.({
        phase: "completed",
        import: completedImport,
        processed: 2,
        total: 2,
        failed: 0,
        message: "",
      });
      return completedImport;
    });

    await user.click(screen.getByRole("button", { name: /start import/i }));

    await waitFor(() => expect(openLocalFrameSourceMock).toHaveBeenCalledTimes(1));
    const [file, video, sourceOptions] = openLocalFrameSourceMock.mock.calls[0] as [
      File,
      unknown,
      { plannedCaptures: unknown },
    ];
    expect(file.name).toBe("film.mkv");
    expect(video).toMatchObject({ durationMs: 120_000, width: 1_280, height: 720 });
    expect(sourceOptions).toEqual({
      plannedCaptures: [
        { sampleTimeMs: 1_400, endMs: 2_000 },
        { sampleTimeMs: 3_400, endMs: 4_000 },
      ],
    });
    expect(captureFrameMock).toHaveBeenNthCalledWith(1, 1_400, 2_000);
    expect(captureFrameMock).toHaveBeenNthCalledWith(2, 3_400, 4_000);
    expect(await screen.findByText(/import complete/i)).toBeInTheDocument();
    await waitFor(() => expect(closeFrameSourceMock).toHaveBeenCalledTimes(1));
  });

  test("reads an embedded track on the phone before starting", async () => {
    const user = await openDialog();
    await chooseFilm(user);

    await user.click(screen.getByRole("button", { name: /read embedded tracks/i }));
    await waitFor(() => expect(listEmbeddedTracksMock).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/#2 · eng · subrip · English · default/)).toBeInTheDocument();
    expect(await screen.findByText("1 cue")).toBeInTheDocument();
    expect(await screen.findByText(/#2 · eng · subrip · English · default · 1 cue/)).toBeInTheDocument();
    expect(extractEmbeddedSrtMock).toHaveBeenCalledWith(expect.any(File), 2, expect.any(Function));
    expect(screen.getByRole("button", { name: /start import/i })).toBeEnabled();
  });

  test("shows elapsed reading progress while an embedded track is still being read", async () => {
    let resolveExtract!: (value: { text: string; filename: string }) => void;
    extractEmbeddedSrtMock.mockImplementation((
      _file: File,
      _index: number,
      onProgress?: (progress: unknown) => void,
    ) => {
      onProgress?.({ phase: "extracting", ratio: 0.5, cueCount: 42 });
      return new Promise((resolve) => {
        resolveExtract = resolve;
      });
    });

    const user = await openDialog();
    await chooseFilm(user);
    await user.click(screen.getByRole("button", { name: /read embedded tracks/i }));

    expect(await screen.findByText(/reading the selected subtitle track/i)).toBeInTheDocument();
    expect(screen.getByText(/reading subtitle cues from the film/i)).toBeInTheDocument();
    expect(screen.getByText(/42 cues found so far/i)).toBeInTheDocument();
    expect(await screen.findByRole("progressbar", { name: /subtitle reading progress/i }))
      .toHaveAttribute("aria-valuenow", "50");
    expect(screen.getByRole("button", { name: /reading subtitles/i })).toBeDisabled();

    resolveExtract({ text: "1\n00:00:01,000 --> 00:00:02,000\nHello\n", filename: "film.srt" });

    expect(await screen.findByText("1 cue")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /start import/i })).toBeEnabled();
  });

  test("keeps cue counts for tracks that were already read", async () => {
    const secondTrack: VideoSubtitleTrack = {
      index: 3,
      codec: "subrip",
      language: "ara",
      title: null,
      textBased: true,
      forced: false,
      default: false,
    };
    listEmbeddedTracksMock.mockResolvedValue([track, secondTrack]);
    extractEmbeddedSrtMock.mockImplementation(async (_file: File, index: number) => ({
      text: index === 2
        ? "1\n00:00:01,000 --> 00:00:02,000\nHello\n"
        : "1\n00:00:01,000 --> 00:00:02,000\nMerhaba\n\n2\n00:00:03,000 --> 00:00:04,000\nWorld\n",
      filename: "film.srt",
    }));

    const user = await openDialog();
    await chooseFilm(user);
    await user.click(screen.getByRole("button", { name: /read embedded tracks/i }));
    expect(await screen.findByText(/#2 · eng · subrip · English · default · 1 cue/)).toBeInTheDocument();

    await user.click(screen.getByRole("combobox"));
    await user.click(await screen.findByRole("option", { name: /#3 · ara · subrip/ }));
    expect(await screen.findByText("#3 · ara · subrip · 2 cues")).toBeInTheDocument();

    await user.click(screen.getByRole("combobox"));
    expect(await screen.findByRole("option", { name: /#2 · eng · subrip · English · default · 1 cue/ })).toBeInTheDocument();
  });

  test("plans WebCodecs captures from server cues when resuming an import", async () => {
    const file = new File(["film"], "film.mkv", { type: "video/x-matroska", lastModified: 1 });
    savePhoneImportState({
      importId: "import-1",
      filename: "film.mkv",
      size: file.size,
      lastModified: file.lastModified,
      sourceTitle: "Film",
      savedAt: "2026-11-01T00:00:00.000Z",
    });
    getRemoteImportMock.mockResolvedValue({
      import: { ...completedImport, status: "processing", processedCues: 1, totalCues: 2 },
    });
    listRemoteCuesMock.mockResolvedValue({
      cues: [{
        id: "cue-2",
        position: 1,
        startMs: 3_000,
        endMs: 4_000,
        sampleTimeMs: 3_400,
        text: "World",
        status: "pending",
        errorMessage: null,
      }],
      nextPosition: null,
    });
    runPhoneImportMock.mockImplementationOnce(async (options: {
      captureFrame: (timeMs: number, endMs: number) => Promise<Blob>;
      onProgress?: (progress: unknown) => void;
    }) => {
      await options.captureFrame(3_400, 4_000);
      options.onProgress?.({
        phase: "completed",
        import: completedImport,
        processed: 2,
        total: 2,
        failed: 0,
        message: "",
      });
      return completedImport;
    });

    const user = await openDialog();
    expect(await screen.findByText(/continue import of/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /choose the same film/i }));
    await user.upload(screen.getByLabelText("Film"), file);

    await waitFor(() => expect(openLocalFrameSourceMock).toHaveBeenCalledTimes(1));
    expect(listRemoteCuesMock).toHaveBeenCalledWith(
      "import-1",
      { status: "pending", afterPosition: -1, limit: 100 },
      expect.anything(),
    );
    const [, , sourceOptions] = openLocalFrameSourceMock.mock.calls[0] as [
      File,
      unknown,
      { plannedCaptures: unknown },
    ];
    expect(sourceOptions).toEqual({
      plannedCaptures: [{ sampleTimeMs: 3_400, endMs: 4_000 }],
    });
    await waitFor(() => expect(runPhoneImportMock).toHaveBeenCalledWith(
      expect.objectContaining({ existingImportId: "import-1" }),
    ));
  });

  test("offers to continue a saved import", async () => {
    savePhoneImportState({
      importId: "import-1",
      filename: "film.mkv",
      size: 5,
      lastModified: 1,
      sourceTitle: "Film",
      savedAt: "2026-11-01T00:00:00.000Z",
    });
    getRemoteImportMock.mockResolvedValue({
      import: { ...completedImport, status: "processing", processedCues: 1, totalCues: 4 },
    });

    const user = await openDialog();

    expect(await screen.findByText(/continue import of “film\.mkv”/i)).toBeInTheDocument();
    expect(screen.getByText(/1 of 4 cues are already settled/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /discard/i }));
    expect(window.localStorage.getItem("wordkeep:phone-video-import")).toBeNull();
  });
});
