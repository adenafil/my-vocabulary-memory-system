import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { YouTubeMomentPlayer } from "./youtube-moment-player";
import type { YouTubeMoment } from "./youtube-moment";

const mockToast = vi.hoisted(() => ({ info: vi.fn() }));

vi.mock("sonner", () => ({ toast: mockToast }));

const mockApi = vi.hoisted(() => {
  const player = {
    cueVideoById: vi.fn(),
    destroy: vi.fn(),
    getCurrentTime: vi.fn(() => 0),
    getPlayerState: vi.fn(() => -1),
    getVideoData: vi.fn(() => ({ video_id: state.videoId ?? undefined })),
    loadVideoById: vi.fn(),
    mute: vi.fn(),
    pauseVideo: vi.fn(),
    playVideo: vi.fn(),
    seekTo: vi.fn(),
    setPlaybackRate: vi.fn(),
    unMute: vi.fn(),
  };
  const state: {
    videoId: string | null;
    onReady: ((event: { target: typeof player }) => void) | null;
    onStateChange: ((event: { target: typeof player; data: number }) => void) | null;
    onError: ((event: { target: typeof player; data: number }) => void) | null;
  } = { videoId: null, onReady: null, onStateChange: null, onError: null };

  class MockPlayer {
    cueVideoById = player.cueVideoById;
    destroy = player.destroy;
    getCurrentTime = player.getCurrentTime;
    getPlayerState = player.getPlayerState;
    getVideoData = player.getVideoData;
    loadVideoById = vi.fn((options: { videoId: string }) => {
      state.videoId = options.videoId;
      player.loadVideoById(options);
    });
    mute = player.mute;
    pauseVideo = player.pauseVideo;
    playVideo = player.playVideo;
    seekTo = player.seekTo;
    setPlaybackRate = player.setPlaybackRate;
    unMute = player.unMute;

    constructor(_element: HTMLElement, options: { events?: { onReady?: typeof state.onReady; onStateChange?: typeof state.onStateChange; onError?: typeof state.onError } }) {
      state.onReady = options.events?.onReady ?? null;
      state.onStateChange = options.events?.onStateChange ?? null;
      state.onError = options.events?.onError ?? null;
      state.onReady?.({ target: this });
    }
  }

  return {
    player,
    state,
    load: vi.fn(async () => ({
      Player: MockPlayer,
      PlayerState: { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 },
    })),
  };
});

vi.mock("./youtube-iframe-api", () => ({ loadYouTubeIframeApi: mockApi.load }));

const moment: YouTubeMoment = {
  videoId: "dQw4w9WgXcQ",
  startMs: 164_800,
  endMs: 166_500,
  hasCueRange: true,
  playableInEmbed: true,
};

let visibilityState: DocumentVisibilityState = "visible";
Object.defineProperty(document, "visibilityState", {
  configurable: true,
  get: () => visibilityState,
});

function setDocumentVisibility(next: DocumentVisibilityState) {
  visibilityState = next;
  document.dispatchEvent(new Event("visibilitychange"));
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.localStorage.clear();
  visibilityState = "visible";
  mockApi.player.getCurrentTime.mockReturnValue(0);
  mockApi.player.getPlayerState.mockReturnValue(-1);
  mockApi.state.videoId = null;
  mockApi.state.onReady = null;
  mockApi.state.onStateChange = null;
  mockApi.state.onError = null;
});

describe("YouTubeMomentPlayer", () => {
  test("renders a facade with the capture frame until the user presses play", async () => {
    const user = userEvent.setup();
    render(<YouTubeMomentPlayer moment={moment} posterUrl="https://cdn.example/frame.webp" title="A scene" channel="A channel" />);

    expect(screen.getByRole("button", { name: "Play this moment from 00:02:44–00:02:46" })).toBeInTheDocument();
    expect(screen.getByText(/A scene/)).toHaveTextContent("A channel");
    expect(document.querySelector("iframe")).toBeNull();
    expect(document.querySelector("img")).toHaveAttribute("src", "https://cdn.example/frame.webp");

    await user.click(screen.getByRole("button", { name: "Play this moment from 00:02:44–00:02:46" }));

    const iframe = document.querySelector("iframe");
    expect(iframe).not.toBeNull();
    expect(iframe?.getAttribute("src")).toContain("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(iframe?.getAttribute("src")).toContain("start=164");
    // The JS API owns the cue boundary. A baked-in end would outlive a later
    // seek and cut a reused player's next cue at the old end.
    expect(iframe?.getAttribute("src")).not.toContain("end=");
    expect(iframe?.getAttribute("src")).toContain("autoplay=1");
    expect(iframe?.getAttribute("src")).not.toContain("mute=1");
    expect(iframe?.getAttribute("src")).toContain("enablejsapi=1");
    // The native YouTube bar is hidden; the rail below owns playback.
    expect(iframe?.getAttribute("src")).toContain("controls=0");
    expect(iframe?.getAttribute("src")).toContain("fs=0");
    expect(iframe?.getAttribute("src")).toContain("disablekb=1");
    expect(iframe?.getAttribute("src")).toContain("iv_load_policy=3");
    expect(iframe?.hasAttribute("allowfullscreen")).toBe(false);
    expect(iframe?.getAttribute("allow")).toContain("autoplay");
  });

  test("links out instead of mounting an iframe when the channel disables embedding", () => {
    render(<YouTubeMomentPlayer
      moment={{ ...moment, playableInEmbed: false }}
      posterUrl="https://cdn.example/frame.webp"
      title="A scene"
      autoActivate
    />);

    expect(screen.getByRole("group", { name: "Playback on YouTube" })).toBeInTheDocument();
    expect(screen.getByText("This moment plays on YouTube.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Watch on YouTube at 00:02:44–00:02:46/ }))
      .toHaveAttribute("href", "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=164s");
    expect(document.querySelector("iframe")).toBeNull();
    expect(mockApi.load).not.toHaveBeenCalled();
    // Loop and speed would be dead controls, so the rail becomes a link.
    expect(screen.queryByRole("button", { name: /Replay/ })).not.toBeInTheDocument();
  });

  test("replaces the native YouTube controls with app-owned play and pause", async () => {
    const user = userEvent.setup();
    render(<YouTubeMomentPlayer moment={moment} autoActivate />);
    await waitFor(() => expect(mockApi.state.onStateChange).not.toBeNull());

    await act(async () => {
      mockApi.state.onStateChange?.({ target: mockApi.player, data: 1 });
    });

    await user.click(screen.getByRole("button", { name: "Pause moment" }));
    expect(mockApi.player.pauseVideo).toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Play moment" }));
    expect(mockApi.player.playVideo).toHaveBeenCalled();
  });

  test("covers the paused player so YouTube cards and recommendations stay hidden", async () => {
    const user = userEvent.setup();
    render(<YouTubeMomentPlayer moment={moment} posterUrl="https://cdn.example/frame.webp" title="A scene" channel="A channel" autoActivate />);
    await waitFor(() => expect(mockApi.state.onStateChange).not.toBeNull());

    await act(async () => {
      mockApi.state.onStateChange?.({ target: mockApi.player, data: 1 });
    });

    await user.click(screen.getByRole("button", { name: "Pause moment" }));

    const cover = screen.getByRole("button", { name: "Resume this moment" });
    expect(within(cover).getByText("Paused")).toBeInTheDocument();
    expect(within(cover).getByText(/A scene/)).toHaveTextContent("A channel");
    expect(within(cover).getByText("00:02:44–00:02:46")).toBeInTheDocument();
    expect(document.querySelector('img[src="https://cdn.example/frame.webp"]')).not.toBeNull();

    mockApi.player.playVideo.mockClear();
    await user.click(cover);
    expect(mockApi.player.playVideo).toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Resume this moment" })).not.toBeInTheDocument();
  });

  test("does not show the paused cover while the app holds the cue for OCR", async () => {
    const view = render(<YouTubeMomentPlayer moment={moment} autoActivate />);
    await waitFor(() => expect(mockApi.player.playVideo).toHaveBeenCalled());

    view.rerender(<YouTubeMomentPlayer moment={moment} autoActivate paused />);

    await waitFor(() => expect(mockApi.player.pauseVideo).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "Resume this moment" })).not.toBeInTheDocument();
  });

  test("starts a hover preview with sound and mutes without rebuilding the iframe", async () => {
    const user = userEvent.setup();
    const onSoundChange = vi.fn();
    const view = render(<YouTubeMomentPlayer moment={moment} preview autoActivate soundOn onSoundChange={onSoundChange} />);

    await waitFor(() => expect(mockApi.player.unMute).toHaveBeenCalled());
    expect(mockApi.player.mute).not.toHaveBeenCalled();
    expect(document.querySelector("iframe")?.getAttribute("src")).not.toContain("mute=1");
    // The JS API owns the cue loop; the embed must not loop the whole video.
    expect(document.querySelector("iframe")?.getAttribute("src")).not.toContain("loop=1");
    expect(document.querySelector("iframe")?.getAttribute("src")).not.toContain("playlist=");
    // A preview is chrome-free: the card already carries the title and actions.
    expect(screen.queryByRole("button", { name: /Loop/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Replay/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Mute this moment" }));
    expect(onSoundChange).toHaveBeenCalledWith(false);

    const iframe = document.querySelector("iframe");
    mockApi.player.mute.mockClear();
    view.rerender(<YouTubeMomentPlayer moment={moment} preview autoActivate soundOn={false} onSoundChange={onSoundChange} />);

    await waitFor(() => expect(mockApi.player.mute).toHaveBeenCalled());
    expect(document.querySelector("iframe")).toBe(iframe);
  });

  test("offers to mute a preview again after sound is on", async () => {
    const user = userEvent.setup();
    const onSoundChange = vi.fn();
    render(<YouTubeMomentPlayer moment={moment} preview autoActivate soundOn onSoundChange={onSoundChange} />);

    await waitFor(() => expect(mockApi.player.unMute).toHaveBeenCalled());

    await user.click(screen.getByRole("button", { name: "Mute this moment" }));
    expect(onSoundChange).toHaveBeenCalledWith(false);
  });

  test("starts from the exact cue boundary once the player is ready", async () => {
    render(<YouTubeMomentPlayer moment={moment} autoActivate />);

    await waitFor(() => expect(mockApi.load).toHaveBeenCalled());
    await waitFor(() => expect(mockApi.player.seekTo).toHaveBeenCalledWith(164.8, true));
    expect(mockApi.player.playVideo).toHaveBeenCalled();
  });

  test("keeps the player alive and seeks when the next cue uses the same video", async () => {
    const view = render(<YouTubeMomentPlayer moment={moment} posterUrl="https://cdn.example/frame.webp" autoActivate />);
    await waitFor(() => expect(mockApi.player.seekTo).toHaveBeenCalledWith(164.8, true));
    await act(async () => {
      mockApi.state.onStateChange?.({ target: mockApi.player, data: 1 });
    });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    const iframe = document.querySelector("iframe");
    expect(iframe).not.toBeNull();
    const originalSrc = iframe?.getAttribute("src");
    mockApi.player.playVideo.mockClear();

    view.rerender(<YouTubeMomentPlayer moment={{ ...moment, startMs: 170_000, endMs: 172_000 }} posterUrl="https://cdn.example/frame.webp" autoActivate />);

    await waitFor(() => expect(mockApi.player.seekTo).toHaveBeenLastCalledWith(170, true));
    expect(mockApi.player.playVideo).toHaveBeenCalled();
    // The badge waits out a quick seek instead of flashing on every cue change.
    expect(await screen.findByRole("status")).toHaveTextContent("Loading cue");
    expect(document.querySelector('img[src="https://cdn.example/frame.webp"]')).not.toBeNull();
    expect(document.querySelector("iframe")).toBe(iframe);
    expect(iframe?.getAttribute("src")).toBe(originalSrc);
    expect(mockApi.player.loadVideoById).not.toHaveBeenCalled();
    expect(mockApi.player.destroy).not.toHaveBeenCalled();

    await act(async () => {
      mockApi.state.onStateChange?.({ target: mockApi.player, data: 1 });
    });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(document.querySelector('img[src="https://cdn.example/frame.webp"]')).toBeNull();
  });

  test("does not inherit the previous cue end when the next cue overlaps it", async () => {
    const view = render(<YouTubeMomentPlayer moment={moment} autoActivate />);
    await waitFor(() => expect(mockApi.player.seekTo).toHaveBeenCalledWith(164.8, true));
    await act(async () => {
      mockApi.state.onStateChange?.({ target: mockApi.player, data: 1 });
    });

    const iframe = document.querySelector("iframe");
    expect(iframe).not.toBeNull();
    const originalSrc = iframe?.getAttribute("src");
    // The previous cue's rounded end (167s) must not be baked into the reused
    // player: it would stop this cue at 167s and loop it early.
    expect(originalSrc).not.toContain("end=");
    mockApi.player.seekTo.mockClear();
    mockApi.player.playVideo.mockClear();

    view.rerender(<YouTubeMomentPlayer moment={{ ...moment, startMs: 166_000, endMs: 172_000 }} autoActivate />);

    await waitFor(() => expect(mockApi.player.seekTo).toHaveBeenLastCalledWith(166, true));
    expect(mockApi.player.playVideo).toHaveBeenCalled();
    expect(mockApi.player.loadVideoById).not.toHaveBeenCalled();
    expect(document.querySelector("iframe")).toBe(iframe);
    expect(iframe?.getAttribute("src")).toBe(originalSrc);
  });

  test("clears the loading cue when a same-video seek starts without a state event", async () => {
    const view = render(<YouTubeMomentPlayer moment={moment} posterUrl="https://cdn.example/frame.webp" autoActivate />);
    await waitFor(() => expect(mockApi.player.seekTo).toHaveBeenCalledWith(164.8, true));
    await act(async () => {
      mockApi.state.onStateChange?.({ target: mockApi.player, data: 1 });
    });

    mockApi.player.getPlayerState.mockReturnValue(-1);
    mockApi.player.getCurrentTime.mockReturnValue(170);
    view.rerender(<YouTubeMomentPlayer moment={{ ...moment, startMs: 170_000, endMs: 172_000 }} posterUrl="https://cdn.example/frame.webp" autoActivate />);

    await waitFor(() => expect(mockApi.player.seekTo).toHaveBeenLastCalledWith(170, true));
    expect(await screen.findByRole("status")).toHaveTextContent("Loading cue");

    mockApi.player.getPlayerState.mockReturnValue(1);
    await waitFor(() => expect(screen.queryByRole("status")).not.toBeInTheDocument());
  });

  test("swaps to a different video without recreating the iframe", async () => {
    const view = render(<YouTubeMomentPlayer moment={moment} autoActivate />);
    await waitFor(() => expect(mockApi.player.seekTo).toHaveBeenCalled());

    const iframe = document.querySelector("iframe");
    expect(iframe).not.toBeNull();

    view.rerender(<YouTubeMomentPlayer moment={{ ...moment, videoId: "M7lc1UVf-VE", startMs: 10_000, endMs: 12_000 }} autoActivate />);

    await waitFor(() => expect(mockApi.player.loadVideoById).toHaveBeenCalledWith({
      videoId: "M7lc1UVf-VE",
      startSeconds: 10,
    }));
    expect(document.querySelector("iframe")).toBe(iframe);
    expect(mockApi.player.destroy).not.toHaveBeenCalled();
  });

  test("keeps the saved frame over the player until the cue starts playing", async () => {
    render(<YouTubeMomentPlayer moment={moment} posterUrl="https://cdn.example/frame.webp" autoActivate />);

    expect(await screen.findByRole("status")).toHaveTextContent("Loading cue");
    expect(document.querySelector('img[src="https://cdn.example/frame.webp"]')).not.toBeNull();

    await act(async () => {
      mockApi.state.onStateChange?.({ target: mockApi.player, data: 1 });
    });

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(document.querySelector('img[src="https://cdn.example/frame.webp"]')).toBeNull();
  });

  test("reloads the fallback iframe when the API is unavailable", async () => {
    mockApi.load
      .mockRejectedValueOnce(new Error("blocked"))
      .mockRejectedValueOnce(new Error("blocked"));
    const view = render(<YouTubeMomentPlayer moment={moment} autoActivate />);
    await waitFor(() => expect(mockApi.load).toHaveBeenCalledTimes(2));

    const iframe = document.querySelector("iframe");
    expect(iframe?.getAttribute("src")).toContain("start=164");

    view.rerender(<YouTubeMomentPlayer moment={{ ...moment, startMs: 200_000, endMs: 202_000 }} autoActivate />);

    await waitFor(() => expect(iframe?.getAttribute("src")).toContain("start=200"));
  });

  test("loops back to the cue start by default", async () => {
    render(<YouTubeMomentPlayer moment={moment} autoActivate />);
    await waitFor(() => expect(mockApi.state.onStateChange).not.toBeNull());

    await act(async () => {
      mockApi.state.onStateChange?.({ target: mockApi.player, data: 1 });
      mockApi.state.onStateChange?.({ target: mockApi.player, data: 0 });
    });

    expect(mockApi.player.seekTo).toHaveBeenLastCalledWith(164.8, true);
    expect(mockApi.player.playVideo.mock.calls.length).toBeGreaterThan(1);
    expect(screen.getByRole("button", { name: "Looping" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByText("Replay moment")).not.toBeInTheDocument();
  });

  test("loops a preview cue without offering a replay", async () => {
    render(<YouTubeMomentPlayer moment={moment} preview autoActivate soundOn />);
    await waitFor(() => expect(mockApi.state.onStateChange).not.toBeNull());

    await act(async () => {
      mockApi.state.onStateChange?.({ target: mockApi.player, data: 1 });
      mockApi.state.onStateChange?.({ target: mockApi.player, data: 0 });
    });

    expect(mockApi.player.seekTo).toHaveBeenLastCalledWith(164.8, true);
    expect(mockApi.player.playVideo.mock.calls.length).toBeGreaterThan(1);
    expect(screen.queryByText("Replay moment")).not.toBeInTheDocument();
  });

  test("warns once that looping does not survive backgrounding", async () => {
    const user = userEvent.setup();
    render(<YouTubeMomentPlayer moment={moment} autoActivate />);
    await waitFor(() => expect(mockApi.state.onStateChange).not.toBeNull());

    await user.click(screen.getByRole("button", { name: "Looping" }));
    await user.click(screen.getByRole("button", { name: "Loop" }));

    expect(mockToast.info).toHaveBeenCalledWith(
      "Looping plays only while this screen stays open.",
      expect.objectContaining({
        id: "youtube-background-playback",
        description: expect.stringContaining("YouTube pauses embedded playback"),
      }),
    );

    // Turning the loop off and on again must not repeat the hint.
    await user.click(screen.getByRole("button", { name: "Looping" }));
    await user.click(screen.getByRole("button", { name: "Loop" }));
    expect(mockToast.info).toHaveBeenCalledTimes(1);
  });

  test("offers YouTube when a looping cue is paused by backgrounding", async () => {
    render(<YouTubeMomentPlayer moment={moment} autoActivate />);
    await waitFor(() => expect(mockApi.state.onStateChange).not.toBeNull());

    await act(async () => {
      mockApi.state.onStateChange?.({ target: mockApi.player, data: 1 });
    });
    mockToast.info.mockClear();

    mockApi.player.getPlayerState.mockReturnValue(2);
    act(() => setDocumentVisibility("hidden"));
    act(() => setDocumentVisibility("visible"));

    await waitFor(() => expect(mockToast.info).toHaveBeenCalledWith(
      "YouTube paused this looping cue in the background.",
      expect.objectContaining({
        id: "youtube-background-playback",
        action: expect.objectContaining({ label: "Open on YouTube" }),
      }),
    ), { timeout: 2_000 });
  });

  test("does not offer YouTube when a looping cue keeps playing in the background", async () => {
    render(<YouTubeMomentPlayer moment={moment} autoActivate />);
    await waitFor(() => expect(mockApi.state.onStateChange).not.toBeNull());

    await act(async () => {
      mockApi.state.onStateChange?.({ target: mockApi.player, data: 1 });
    });
    mockToast.info.mockClear();

    mockApi.player.getPlayerState.mockReturnValue(1);
    act(() => setDocumentVisibility("hidden"));
    act(() => setDocumentVisibility("visible"));

    await new Promise(resolve => window.setTimeout(resolve, 800));
    expect(mockToast.info).not.toHaveBeenCalled();
  });

  test("does not offer YouTube when the loop is off", async () => {
    const user = userEvent.setup();
    render(<YouTubeMomentPlayer moment={moment} autoActivate />);
    await waitFor(() => expect(mockApi.state.onStateChange).not.toBeNull());

    await user.click(screen.getByRole("button", { name: "Looping" }));
    await act(async () => {
      mockApi.state.onStateChange?.({ target: mockApi.player, data: 1 });
    });
    mockToast.info.mockClear();

    mockApi.player.getPlayerState.mockReturnValue(2);
    act(() => setDocumentVisibility("hidden"));
    act(() => setDocumentVisibility("visible"));

    await new Promise(resolve => window.setTimeout(resolve, 800));
    expect(mockToast.info).not.toHaveBeenCalled();
  });

  test("stops at the cue end and offers a replay when the loop is off", async () => {
    const user = userEvent.setup();
    render(<YouTubeMomentPlayer moment={moment} autoActivate />);
    await waitFor(() => expect(mockApi.state.onStateChange).not.toBeNull());

    await user.click(screen.getByRole("button", { name: "Looping" }));
    await act(async () => {
      mockApi.state.onStateChange?.({ target: mockApi.player, data: 1 });
      mockApi.state.onStateChange?.({ target: mockApi.player, data: 0 });
    });

    expect(mockApi.player.pauseVideo).toHaveBeenCalled();
    expect(screen.getByText("Replay moment")).toBeInTheDocument();
  });

  test("shows a watch fallback when YouTube refuses to embed the video", async () => {
    render(<YouTubeMomentPlayer moment={moment} autoActivate />);
    await waitFor(() => expect(mockApi.state.onError).not.toBeNull());

    await act(async () => {
      mockApi.state.onError?.({ target: mockApi.player, data: 150 });
    });

    expect(screen.getByRole("alert")).toHaveTextContent("YouTube refused to play this moment in the app.");
    const link = within(screen.getByRole("alert")).getByRole("link", { name: /Open on YouTube/i });
    expect(link).toHaveAttribute("href", "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=164s");
  });

  test("pauses on request without unmounting the cue", async () => {
    const view = render(<YouTubeMomentPlayer moment={moment} autoActivate />);
    await waitFor(() => expect(mockApi.player.playVideo).toHaveBeenCalled());

    view.rerender(<YouTubeMomentPlayer moment={moment} autoActivate paused />);

    await waitFor(() => expect(mockApi.player.pauseVideo).toHaveBeenCalled());
    expect(mockApi.player.destroy).not.toHaveBeenCalled();
  });

  test("keeps a looping cue paused when the pause lands on the cue boundary", async () => {
    const view = render(<YouTubeMomentPlayer moment={moment} autoActivate />);
    await waitFor(() => expect(mockApi.state.onStateChange).not.toBeNull());

    await act(async () => {
      mockApi.state.onStateChange?.({ target: mockApi.player, data: 1 });
    });

    mockApi.player.getCurrentTime.mockReturnValue(166.4);
    mockApi.player.playVideo.mockClear();
    mockApi.player.seekTo.mockClear();

    view.rerender(<YouTubeMomentPlayer moment={moment} autoActivate paused />);
    await waitFor(() => expect(mockApi.player.pauseVideo).toHaveBeenCalled());

    await act(async () => {
      mockApi.state.onStateChange?.({ target: mockApi.player, data: 2 });
    });

    expect(mockApi.player.playVideo).not.toHaveBeenCalled();
    expect(mockApi.player.seekTo).not.toHaveBeenCalled();
  });

  test("does not autoplay when it becomes ready paused", async () => {
    render(<YouTubeMomentPlayer moment={moment} autoActivate paused />);

    await waitFor(() => expect(mockApi.player.pauseVideo).toHaveBeenCalled());
    expect(mockApi.player.playVideo).not.toHaveBeenCalled();
  });

  test("starts a warm preview muted, paused, and without autoplay", async () => {
    render(<YouTubeMomentPlayer moment={moment} preview autoActivate paused resumeOnActivate />);

    await waitFor(() => expect(mockApi.player.pauseVideo).toHaveBeenCalled());

    const iframe = document.querySelector("iframe");
    expect(iframe?.getAttribute("src")).toContain("autoplay=0");
    expect(iframe?.getAttribute("src")).toContain("mute=1");
    expect(mockApi.player.mute).toHaveBeenCalled();
    expect(mockApi.player.playVideo).not.toHaveBeenCalled();
  });

  test("keeps the embed loop as the fallback when the JS API is unavailable", async () => {
    mockApi.load
      .mockRejectedValueOnce(new Error("blocked"))
      .mockRejectedValueOnce(new Error("blocked"))
      .mockRejectedValueOnce(new Error("blocked"));
    render(<YouTubeMomentPlayer moment={moment} preview autoActivate soundOn />);

    await waitFor(() => {
      const src = document.querySelector("iframe")?.getAttribute("src") ?? "";
      expect(src).toContain("loop=1");
      expect(src).toContain("playlist=dQw4w9WgXcQ");
    });
    // The player still opens on the cue while the fallback document loads, and
    // the embed itself stops at the cue end because no API automation exists.
    expect(document.querySelector("iframe")?.getAttribute("src")).toContain("start=164");
    expect(document.querySelector("iframe")?.getAttribute("src")).toContain("end=167");
  });

  test("resumes a warm preview from the cue start without rebuilding the iframe", async () => {
    const view = render(<YouTubeMomentPlayer moment={moment} preview autoActivate paused resumeOnActivate />);
    await waitFor(() => expect(mockApi.player.pauseVideo).toHaveBeenCalled());
    const iframe = document.querySelector("iframe");
    mockApi.player.playVideo.mockClear();
    mockApi.player.unMute.mockClear();
    mockApi.player.seekTo.mockClear();

    view.rerender(<YouTubeMomentPlayer moment={moment} preview autoActivate paused={false} resumeOnActivate />);

    await waitFor(() => expect(mockApi.player.playVideo).toHaveBeenCalled());
    expect(mockApi.player.seekTo).toHaveBeenCalledWith(164.8, true);
    expect(mockApi.player.unMute).toHaveBeenCalled();
    expect(document.querySelector("iframe")).toBe(iframe);
    expect(mockApi.player.destroy).not.toHaveBeenCalled();
  });

  test("loops at the cue end even while the seek guard is still armed", async () => {
    render(<YouTubeMomentPlayer moment={moment} autoActivate />);
    await waitFor(() => expect(mockApi.state.onStateChange).not.toBeNull());
    await waitFor(() => expect(mockApi.player.playVideo).toHaveBeenCalled());

    mockApi.player.getCurrentTime.mockReturnValue(164.8);
    await act(async () => {
      mockApi.state.onStateChange?.({ target: mockApi.player, data: 1 });
    });

    mockApi.player.seekTo.mockClear();
    mockApi.player.playVideo.mockClear();
    // A preview resumed just before the end must still loop the cue instead of
    // letting the embed restart the whole video at 0.
    mockApi.player.getCurrentTime.mockReturnValue(166.4);

    await act(async () => {
      await new Promise(resolve => window.setTimeout(resolve, 650));
    });

    expect(mockApi.player.seekTo).toHaveBeenCalledWith(164.8, true);
    expect(mockApi.player.playVideo).toHaveBeenCalled();
  });

  test("does not flash the loading badge for a seek that settles quickly", async () => {
    const view = render(<YouTubeMomentPlayer moment={moment} autoActivate />);
    await waitFor(() => expect(mockApi.player.seekTo).toHaveBeenCalledWith(164.8, true));
    await act(async () => {
      mockApi.state.onStateChange?.({ target: mockApi.player, data: 1 });
    });

    view.rerender(<YouTubeMomentPlayer moment={{ ...moment, startMs: 170_000, endMs: 172_000 }} autoActivate />);
    await waitFor(() => expect(mockApi.player.seekTo).toHaveBeenLastCalledWith(170, true));

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    await act(async () => {
      await new Promise(resolve => window.setTimeout(resolve, 200));
    });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    await act(async () => {
      mockApi.state.onStateChange?.({ target: mockApi.player, data: 1 });
    });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  test("keeps the duplicated context out of the capture-stage variant", () => {
    render(<YouTubeMomentPlayer moment={moment} contextText="It tuna jalapeno?" variant="stage" />);

    expect(screen.queryByText("It tuna jalapeno?")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Play this moment from 00:02:44–00:02:46" })).toBeInTheDocument();
  });

  test("keeps the context in the standalone card variant", () => {
    render(<YouTubeMomentPlayer moment={moment} contextText="It tuna jalapeno?" />);

    expect(screen.getByText("It tuna jalapeno?")).toBeInTheDocument();
  });

  test("destroys the player on unmount", async () => {
    const view = render(<YouTubeMomentPlayer moment={moment} autoActivate />);
    await waitFor(() => expect(mockApi.load).toHaveBeenCalled());

    view.unmount();
    expect(mockApi.player.destroy).toHaveBeenCalled();
  });
});
