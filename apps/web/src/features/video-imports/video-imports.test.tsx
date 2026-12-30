import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router";
import { toast } from "sonner";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { VideoFile, VideoImport, VideoProbe, YouTubeCaptionTrack, YouTubeInspection } from "@/types/api";
import {
  cancelVideoImport,
  createVideoImport,
  createYouTubeImport,
  inspectVideo,
  inspectYouTube,
  listVideoFiles,
  listVideoImports,
  retryVideoImport,
  runVideoImport,
} from "./video-import-api";
import { VideoImportDialog } from "./video-import-dialog";
import { VideoImportProgress } from "./video-import-progress";

vi.mock("./video-import-api", () => ({
  cancelVideoImport: vi.fn(),
  createVideoImport: vi.fn(),
  createYouTubeImport: vi.fn(),
  inspectVideo: vi.fn(),
  inspectYouTube: vi.fn(),
  listVideoFiles: vi.fn(),
  listVideoImports: vi.fn(),
  retryVideoImport: vi.fn(),
  runVideoImport: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

const mockedListFiles = vi.mocked(listVideoFiles);
const mockedInspect = vi.mocked(inspectVideo);
const mockedCreate = vi.mocked(createVideoImport);
const mockedInspectYouTube = vi.mocked(inspectYouTube);
const mockedCreateYouTube = vi.mocked(createYouTubeImport);
const mockedListImports = vi.mocked(listVideoImports);
const mockedCancel = vi.mocked(cancelVideoImport);
const mockedRetry = vi.mocked(retryVideoImport);
const mockedRun = vi.mocked(runVideoImport);

/** Radix measures its popper content with ResizeObserver, which jsdom lacks. */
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

const files: VideoFile[] = [
  { filename: "La.boum.1980.mkv", sizeBytes: 1_048_576, modifiedAt: "2026-10-31T18:00:00.000Z", inUse: false },
  { filename: "busy.mkv", sizeBytes: 2_048, modifiedAt: "2026-10-30T18:00:00.000Z", inUse: true },
];

const probe: VideoProbe = {
  filename: "La.boum.1980.mkv",
  durationMs: 6_628_000,
  width: 1_196,
  height: 720,
  videoCodec: "h264",
  pixFmt: "yuv420p",
  colorTransfer: "bt709",
  colorPrimaries: "bt709",
  isHdr: false,
  hasAudio: true,
  subtitleTracks: [
    { index: 2, codec: "subrip", language: "eng", title: "English", textBased: true, forced: false, default: true },
    { index: 3, codec: "hdmv_pgs_subtitle", language: "ind", title: null, textBased: false, forced: false, default: false },
  ],
};

const activeImport: VideoImport = {
  id: "import-1",
  captureSessionId: "session-1",
  uploadBatchId: "batch-1",
  sourceKind: "server_inbox",
  sourceFilename: "La.boum.1980.mkv",
  sourceSizeBytes: 1_048_576,
  sourceTitle: "La Boum",
  sourceUrl: null,
  sourceVideoId: null,
  sourceChannel: null,
  sourceDurationMs: null,
  videoHeight: null,
  downloadedAt: null,
  subtitleSource: "embedded",
  subtitleTrackIndex: 2,
  subtitleLanguage: "eng",
  subtitleFilename: null,
  subtitleOrigin: null,
  subtitleTranslated: false,
  status: "processing",
  totalCues: 1_012,
  processedCues: 120,
  failedCues: 0,
  skippedCues: 0,
  offsetMs: 0,
  burnSubtitle: true,
  captureFrames: true,
  errorMessage: null,
  createdAt: "2026-10-31T10:00:00.000Z",
  updatedAt: "2026-10-31T10:05:00.000Z",
  startedAt: "2026-10-31T10:01:00.000Z",
  completedAt: null,
  sourceDeletedAt: null,
  runRequestedAt: null,
  sessionName: "La Boum",
};

const youtubeTrack: YouTubeCaptionTrack = {
  language: "en",
  name: "English",
  origin: "manual",
  formats: ["srt"],
};

const youtubeInspection: YouTubeInspection = {
  video: {
    videoId: "dQw4w9WgXcQ",
    url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    title: "A French film scene",
    channel: "Cinema Clips",
    durationMs: 754_500,
    publishedAt: null,
    isLive: false,
    playableInEmbed: true,
  },
  tracks: [youtubeTrack],
  selectedTrack: youtubeTrack,
  maxHeight: 720,
  cueCount: 12,
  sampleCues: [{ position: 0, startMs: 0, endMs: 2_000, text: "Bonjour." }],
  soundCueCount: 0,
  duplicateCueCount: 0,
};

function renderWithClient(element: ReactNode) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>{element}</MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("video import dialog", () => {
  test("queues a video with the English embedded track", async () => {
    const user = userEvent.setup();
    mockedListFiles.mockResolvedValue({ files });
    mockedInspect.mockResolvedValue({ video: probe });
    mockedCreate.mockResolvedValue({ import: { ...activeImport, status: "queued", totalCues: 0, processedCues: 0 } });
    renderWithClient(<VideoImportDialog captureSessionId="session-1" />);

    await user.click(screen.getByRole("button", { name: /^import$/i }));
    await user.click(await screen.findByRole("combobox", { name: /video file/i }));
    await user.click(await screen.findByRole("option", { name: /La\.boum\.1980\.mkv/ }));

    expect(await screen.findByText("1196 × 720")).toBeInTheDocument();
    expect(screen.getByText("1h 50m")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /queue import/i }));

    await waitFor(() => expect(mockedCreate).toHaveBeenCalledWith(expect.objectContaining({
      filename: "La.boum.1980.mkv",
      captureSessionId: "session-1",
      subtitleSource: "embedded",
      trackIndex: 2,
      burnSubtitle: true,
      sourceTitle: "La boum 1980",
    })));
    expect(toast.success).toHaveBeenCalledWith("Frames queued. Use Run now to start, or wait for the nightly worker.");
  });

  test("skips a forced track and queues a hardsubbed video without burning", async () => {
    const user = userEvent.setup();
    const forcedProbe: VideoProbe = {
      ...probe,
      subtitleTracks: [
        { index: 2, codec: "subrip", language: "eng", title: "English (Forced)", textBased: true, forced: true, default: true },
        { index: 3, codec: "subrip", language: "eng", title: "English", textBased: true, forced: false, default: false },
      ],
    };
    mockedListFiles.mockResolvedValue({ files: [files[0]!] });
    mockedInspect.mockResolvedValue({ video: forcedProbe });
    mockedCreate.mockResolvedValue({ import: { ...activeImport, status: "queued", totalCues: 0, processedCues: 0 } });
    renderWithClient(<VideoImportDialog captureSessionId="session-1" />);

    await user.click(screen.getByRole("button", { name: /^import$/i }));
    await user.click(await screen.findByRole("combobox", { name: /video file/i }));
    await user.click(await screen.findByRole("option", { name: /La\.boum\.1980\.mkv/ }));
    await screen.findByText("1196 × 720");

    await user.click(screen.getByRole("checkbox", { name: /already has subtitles burned in/i }));
    await user.click(screen.getByRole("button", { name: /queue import/i }));

    await waitFor(() => expect(mockedCreate).toHaveBeenCalledWith(expect.objectContaining({
      filename: "La.boum.1980.mkv",
      trackIndex: 3,
      burnSubtitle: false,
    })));
  });

  test("warns and disables queueing when every text track is forced", async () => {
    const user = userEvent.setup();
    mockedListFiles.mockResolvedValue({ files: [files[0]!] });
    mockedInspect.mockResolvedValue({
      video: {
        ...probe,
        subtitleTracks: [
          { index: 2, codec: "subrip", language: "eng", title: "English (Forced)", textBased: true, forced: true, default: true },
        ],
      },
    });
    renderWithClient(<VideoImportDialog captureSessionId="session-1" />);

    await user.click(screen.getByRole("button", { name: /^import$/i }));
    await user.click(await screen.findByRole("combobox", { name: /video file/i }));
    await user.click(await screen.findByRole("option", { name: /La\.boum\.1980\.mkv/ }));

    expect(await screen.findByText(/only has forced or partial text tracks/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /queue import/i })).toBeDisabled();
  });

  test("blocks an HDR video and disables queueing", async () => {
    const user = userEvent.setup();
    mockedListFiles.mockResolvedValue({ files });
    mockedInspect.mockResolvedValue({ video: { ...probe, isHdr: true, colorTransfer: "smpte2084" } });
    renderWithClient(<VideoImportDialog />);

    await user.click(screen.getByRole("button", { name: /^import$/i }));
    await user.click(await screen.findByRole("combobox", { name: /video file/i }));
    await user.click(await screen.findByRole("option", { name: /La\.boum\.1980\.mkv/ }));

    expect(await screen.findByText(/HDR video is not supported yet/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /queue import/i })).toBeDisabled();
    expect(mockedCreate).not.toHaveBeenCalled();
  });

  test("uses an uploaded SRT when the video has no text track", async () => {
    const user = userEvent.setup();
    const srt = new File(["1\n00:00:01,000 --> 00:00:02,000\nHello\n"], "film.srt", { type: "application/x-subrip" });
    mockedListFiles.mockResolvedValue({ files: [files[0]!] });
    mockedInspect.mockResolvedValue({ video: { ...probe, subtitleTracks: [] } });
    mockedCreate.mockResolvedValue({ import: { ...activeImport, status: "queued", totalCues: 1, subtitleSource: "upload" } });
    renderWithClient(<VideoImportDialog captureSessionId="session-1" />);

    await user.click(screen.getByRole("button", { name: /^import$/i }));
    await user.click(await screen.findByRole("combobox", { name: /video file/i }));
    await user.click(await screen.findByRole("option", { name: /La\.boum\.1980\.mkv/ }));
    await screen.findByText(/this file has no text subtitle track/i);

    await user.click(screen.getByRole("radio", { name: /upload srt/i }));
    await user.upload(screen.getByLabelText("SRT file"), srt);
    await user.click(screen.getByRole("button", { name: /queue import/i }));

    await waitFor(() => expect(mockedCreate).toHaveBeenCalledWith(expect.objectContaining({
      filename: "La.boum.1980.mkv",
      subtitleSource: "upload",
      trackIndex: null,
      srt,
    })));
    expect(toast.success).toHaveBeenCalledWith("1 cues queued. Use Run now to start, or wait for the nightly worker.");
  });

  test("clears a checked YouTube video when the link changes", async () => {
    const user = userEvent.setup();
    mockedListFiles.mockResolvedValue({ files: [] });
    mockedInspectYouTube.mockResolvedValue({ youtube: youtubeInspection });
    mockedCreateYouTube.mockResolvedValue({
      import: {
        ...activeImport,
        id: "youtube-import",
        sourceKind: "youtube_url",
        sourceFilename: "dQw4w9WgXcQ.mp4",
        sourceVideoId: "dQw4w9WgXcQ",
        sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        subtitleSource: "youtube",
        subtitleOrigin: "manual",
        totalCues: 12,
        processedCues: 0,
        status: "queued",
      },
    });
    renderWithClient(<VideoImportDialog captureSessionId="session-1" />);

    await user.click(screen.getByRole("button", { name: /^import$/i }));
    await user.click(screen.getByRole("radio", { name: /youtube url/i }));

    const input = screen.getByRole("textbox", { name: /youtube url/i });
    await user.type(input, "https://youtu.be/dQw4w9WgXcQ");
    await user.click(screen.getByRole("button", { name: /check video/i }));

    expect(await screen.findByText("A French film scene")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /queue import/i })).toBeEnabled();

    await user.click(screen.getByRole("radio", { name: /720p/i }));
    await user.clear(input);
    await user.type(input, "https://youtu.be/abcdefghijk");

    expect(screen.queryByText("A French film scene")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /queue import/i })).toBeDisabled();

    mockedInspectYouTube.mockResolvedValue({
      youtube: {
        ...youtubeInspection,
        video: {
          ...youtubeInspection.video,
          videoId: "abcdefghijk",
          url: "https://www.youtube.com/watch?v=abcdefghijk",
          title: "Second film",
        },
      },
    });
    await user.click(screen.getByRole("button", { name: /check video/i }));
    expect(await screen.findByText("Second film")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /^480p/ })).toBeChecked();

    await user.click(screen.getByRole("button", { name: /queue import/i }));
    await waitFor(() => expect(mockedCreateYouTube).toHaveBeenCalledWith(expect.objectContaining({
      url: "https://youtu.be/abcdefghijk",
      captureSessionId: "session-1",
      videoHeight: 480,
    })));
  });

  test("ignores Enter on the YouTube link while an IME is composing", async () => {
    const user = userEvent.setup();
    mockedListFiles.mockResolvedValue({ files: [] });
    renderWithClient(<VideoImportDialog captureSessionId="session-1" />);

    await user.click(screen.getByRole("button", { name: /^import$/i }));
    await user.click(screen.getByRole("radio", { name: /youtube url/i }));
    const input = screen.getByRole("textbox", { name: /youtube url/i });
    await user.type(input, "https://youtu.be/dQw4w9WgXcQ");

    fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });

    expect(mockedInspectYouTube).not.toHaveBeenCalled();
  });

  test("queues a YouTube import at the selected 720p quality", async () => {
    const user = userEvent.setup();
    mockedListFiles.mockResolvedValue({ files: [] });
    mockedInspectYouTube.mockResolvedValue({ youtube: youtubeInspection });
    mockedCreateYouTube.mockResolvedValue({
      import: {
        ...activeImport,
        id: "youtube-import",
        sourceKind: "youtube_url",
        sourceFilename: "dQw4w9WgXcQ.mp4",
        sourceVideoId: "dQw4w9WgXcQ",
        sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        subtitleSource: "youtube",
        subtitleOrigin: "manual",
        videoHeight: 720,
        totalCues: 12,
        processedCues: 0,
        status: "queued",
      },
    });
    renderWithClient(<VideoImportDialog captureSessionId="session-1" />);

    await user.click(screen.getByRole("button", { name: /^import$/i }));
    await user.click(screen.getByRole("radio", { name: /youtube url/i }));
    await user.type(screen.getByRole("textbox", { name: /youtube url/i }), "https://youtu.be/dQw4w9WgXcQ");
    await user.click(screen.getByRole("button", { name: /check video/i }));

    expect(await screen.findByText("A French film scene")).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: /720p/i }));
    await user.click(screen.getByRole("button", { name: /queue import/i }));

    await waitFor(() => expect(mockedCreateYouTube).toHaveBeenCalledWith(expect.objectContaining({
      videoHeight: 720,
    })));
  });

  test("warns when embedding is disabled but still queues the import", async () => {
    const user = userEvent.setup();
    mockedListFiles.mockResolvedValue({ files: [] });
    mockedInspectYouTube.mockResolvedValue({
      youtube: {
        ...youtubeInspection,
        video: { ...youtubeInspection.video, playableInEmbed: false },
      },
    });
    mockedCreateYouTube.mockResolvedValue({
      import: {
        ...activeImport,
        id: "youtube-import",
        sourceKind: "youtube_url",
        sourceFilename: "dQw4w9WgXcQ.mp4",
        sourceVideoId: "dQw4w9WgXcQ",
        sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        subtitleSource: "youtube",
        playableInEmbed: false,
        totalCues: 12,
        processedCues: 0,
        status: "queued",
      },
    });
    renderWithClient(<VideoImportDialog captureSessionId="session-1" />);

    await user.click(screen.getByRole("button", { name: /^import$/i }));
    await user.click(screen.getByRole("radio", { name: /youtube url/i }));
    await user.type(screen.getByRole("textbox", { name: /youtube url/i }), "https://youtu.be/dQw4w9WgXcQ");
    await user.click(screen.getByRole("button", { name: /check video/i }));

    expect(await screen.findByText(/embedding is disabled for this video/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /queue import/i })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: /queue import/i }));
    await waitFor(() => expect(mockedCreateYouTube).toHaveBeenCalled());
  });

  test("disables 720p when the server caps downloads at 480p", async () => {
    const user = userEvent.setup();
    mockedListFiles.mockResolvedValue({ files: [] });
    mockedInspectYouTube.mockResolvedValue({
      youtube: { ...youtubeInspection, maxHeight: 480 },
    });
    renderWithClient(<VideoImportDialog captureSessionId="session-1" />);

    await user.click(screen.getByRole("button", { name: /^import$/i }));
    await user.click(screen.getByRole("radio", { name: /youtube url/i }));
    await user.type(screen.getByRole("textbox", { name: /youtube url/i }), "https://youtu.be/dQw4w9WgXcQ");
    await user.click(screen.getByRole("button", { name: /check video/i }));

    expect(await screen.findByText("A French film scene")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /720p/i })).toBeDisabled();
    expect(screen.getByRole("radio", { name: /^480p/ })).toBeChecked();
  });

  test("opens the phone importer inside the same video sheet", async () => {
    const user = userEvent.setup();
    window.localStorage.clear();
    mockedListFiles.mockResolvedValue({ files: [] });
    renderWithClient(<VideoImportDialog captureSessionId="session-1" />);

    await user.click(screen.getByRole("button", { name: /^import$/i }));
    await user.click(screen.getByRole("radio", { name: /from this device/i }));

    expect(await screen.findByRole("heading", { name: /import from device/i })).toBeInTheDocument();
    expect(screen.getByLabelText("Film")).toBeInTheDocument();
    expect(screen.getByText(/33 MB once/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /queue import/i })).not.toBeInTheDocument();
  });

  test("opens the SRT importer inside the same import sheet", async () => {
    const user = userEvent.setup();
    mockedListFiles.mockResolvedValue({ files: [] });
    renderWithClient(<VideoImportDialog captureSessionId="session-1" />);

    await user.click(screen.getByRole("button", { name: /^import$/i }));
    await user.click(screen.getByRole("radio", { name: /srt only/i }));

    expect(await screen.findByRole("heading", { name: /import subtitles/i })).toBeInTheDocument();
    expect(screen.getByLabelText("File")).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: /video file/i })).not.toBeInTheDocument();
  });

  test("opens the PDF importer inside the same import sheet", async () => {
    const user = userEvent.setup();
    mockedListFiles.mockResolvedValue({ files: [] });
    renderWithClient(<VideoImportDialog captureSessionId="session-1" />);

    await user.click(screen.getByRole("button", { name: /^import$/i }));
    await user.click(screen.getByRole("radio", { name: /^pdf/i }));

    expect(await screen.findByRole("heading", { name: /import a pdf/i })).toBeInTheDocument();
    expect(screen.getByText(/drop a pdf or browse/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /queue import/i })).not.toBeInTheDocument();
  });
});

describe("video import progress", () => {
  test("shows progress and cancels the import with its frames", async () => {
    const user = userEvent.setup();
    mockedListImports.mockResolvedValue({ imports: [activeImport] });
    mockedCancel.mockResolvedValue({ import: { ...activeImport, status: "canceled" } });
    renderWithClient(<VideoImportProgress captureSessionId="session-1" />);

    expect(await screen.findByText("La Boum")).toBeInTheDocument();
    expect(screen.getByText("120 / 1012")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "La.boum.1980.mkv import progress" })).toHaveAttribute("aria-valuenow", "120");
    expect(screen.getByRole("link", { name: /open session/i })).toHaveAttribute("href", "/sessions/session-1");

    await user.click(screen.getByRole("checkbox", { name: /also remove frames created so far/i }));
    await user.click(screen.getByRole("button", { name: /cancel import/i }));

    await waitFor(() => expect(mockedCancel).toHaveBeenCalledWith("import-1", true));
    expect(toast.success).toHaveBeenCalledWith("Video import canceled. Frames created so far are being removed.");
  });

  test("stacks import actions on phones", async () => {
    const failedImport = {
      ...activeImport,
      id: "import-2",
      sourceTitle: "Old film",
      status: "completed" as const,
      processedCues: 1_012,
      failedCues: 3,
    };
    mockedListImports.mockResolvedValue({ imports: [activeImport, failedImport] });
    renderWithClient(<VideoImportProgress captureSessionId="session-1" />);

    const cancel = await screen.findByRole("button", { name: /cancel import/i });
    expect(cancel.parentElement).toHaveClass("grid", "w-full", "grid-cols-1", "sm:flex", "sm:w-auto", "sm:flex-row");
    expect(cancel.parentElement).not.toHaveClass("shrink-0");

    const retry = screen.getByRole("button", { name: /retry failed/i });
    expect(retry.parentElement).toHaveClass("grid", "w-full", "grid-cols-1", "sm:flex", "sm:w-auto", "sm:flex-row");
  });

  test("requests an immediate run for a queued import", async () => {
    const user = userEvent.setup();
    const queued = {
      ...activeImport,
      status: "queued" as const,
      totalCues: 0,
      processedCues: 0,
      startedAt: null,
    };
    mockedListImports.mockResolvedValue({ imports: [queued] });
    mockedRun.mockResolvedValue({
      import: { ...queued, runRequestedAt: "2026-10-31T10:06:00.000Z" },
    });
    renderWithClient(<VideoImportProgress captureSessionId="session-1" />);

    await user.click(await screen.findByRole("button", { name: /run now/i }));

    await waitFor(() => expect(mockedRun).toHaveBeenCalledWith("import-1"));
    expect(toast.success).toHaveBeenCalledWith("Run requested. The worker starts as soon as it is free.");
  });

  test("shows a requested queued import as starting", async () => {
    const requested = {
      ...activeImport,
      status: "queued" as const,
      totalCues: 0,
      processedCues: 0,
      startedAt: null,
      runRequestedAt: "2026-10-31T10:06:00.000Z",
    };
    mockedListImports.mockResolvedValue({ imports: [requested] });
    renderWithClient(<VideoImportProgress captureSessionId="session-1" />);

    expect(await screen.findByText(/run requested\. starting as soon as the worker is free/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /starting/i })).toBeDisabled();
  });

  test("retries failed cues only while the source is kept", async () => {
    const user = userEvent.setup();
    const failed = {
      ...activeImport,
      status: "completed" as const,
      processedCues: 1_012,
      failedCues: 3,
      completedAt: "2026-10-31T11:00:00.000Z",
    };
    mockedListImports.mockResolvedValue({ imports: [failed] });
    mockedRetry.mockResolvedValue({ import: { ...failed, status: "processing", failedCues: 0 } });
    renderWithClient(<VideoImportProgress captureSessionId="session-1" />);

    expect(await screen.findByText(/3 failed · source kept for retry/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /retry failed/i }));

    await waitFor(() => expect(mockedRetry).toHaveBeenCalledWith("import-1"));
    expect(toast.success).toHaveBeenCalledWith("Failed cues are queued again. The worker will pick them up shortly.");
  });

  test("does not offer retry once the source has been deleted", async () => {
    mockedListImports.mockResolvedValue({
      imports: [{
        ...activeImport,
        status: "completed",
        processedCues: 1_012,
        failedCues: 2,
        sourceDeletedAt: "2026-10-31T12:00:00.000Z",
      }],
    });
    renderWithClient(<VideoImportProgress captureSessionId="session-1" />);

    expect(await screen.findByText(/2 failed · source already deleted/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /retry failed/i })).not.toBeInTheDocument();
  });

  test("hides completed imports once every cue succeeded", async () => {
    const completed = {
      ...activeImport,
      id: "import-2",
      sourceTitle: "Old film",
      status: "completed" as const,
      processedCues: 1_012,
      completedAt: "2026-10-31T11:00:00.000Z",
    };
    mockedListImports.mockResolvedValue({ imports: [activeImport, completed] });
    renderWithClient(<VideoImportProgress captureSessionId="session-1" />);

    expect(await screen.findByText("La Boum")).toBeInTheDocument();
    expect(screen.queryByText("Old film")).not.toBeInTheDocument();
  });

  test("keeps session imports out of the Inbox panel", async () => {
    const sessionFailure = {
      ...activeImport,
      status: "completed" as const,
      processedCues: 1_012,
      failedCues: 2,
    };
    const inboxImport = {
      ...activeImport,
      id: "import-inbox",
      captureSessionId: null,
      sessionName: null,
      sourceTitle: "Inbox film",
    };
    mockedListImports.mockResolvedValue({ imports: [sessionFailure, inboxImport] });
    renderWithClient(<VideoImportProgress />);

    expect(await screen.findByText("Inbox film")).toBeInTheDocument();
    expect(screen.queryByText("La Boum")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /open inbox/i })).toHaveAttribute("href", "/inbox");
  });

  test("renders nothing when there are no imports", async () => {
    mockedListImports.mockResolvedValue({ imports: [] });
    const { container } = renderWithClient(<VideoImportProgress />);

    await waitFor(() => expect(mockedListImports).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
