import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { YouTubeMomentPlayer } from "./youtube-moment-player";
import type { YouTubeMoment } from "./youtube-moment";

const mockApi = vi.hoisted(() => {
  const player = {
    destroy: vi.fn(),
    getCurrentTime: vi.fn(() => 0),
    pauseVideo: vi.fn(),
    playVideo: vi.fn(),
    seekTo: vi.fn(),
    setPlaybackRate: vi.fn(),
  };
  const state: {
    onReady: ((event: { target: typeof player }) => void) | null;
    onStateChange: ((event: { target: typeof player; data: number }) => void) | null;
    onError: ((event: { target: typeof player; data: number }) => void) | null;
  } = { onReady: null, onStateChange: null, onError: null };

  class MockPlayer {
    destroy = player.destroy;
    getCurrentTime = player.getCurrentTime;
    pauseVideo = player.pauseVideo;
    playVideo = player.playVideo;
    seekTo = player.seekTo;
    setPlaybackRate = player.setPlaybackRate;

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
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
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
    expect(iframe?.getAttribute("src")).toContain("end=167");
    expect(iframe?.getAttribute("src")).toContain("autoplay=1");
    expect(iframe?.getAttribute("src")).toContain("enablejsapi=1");
    expect(iframe?.getAttribute("allow")).toContain("autoplay");
  });

  test("starts from the exact cue boundary once the player is ready", async () => {
    render(<YouTubeMomentPlayer moment={moment} autoActivate />);

    await waitFor(() => expect(mockApi.load).toHaveBeenCalled());
    await waitFor(() => expect(mockApi.player.seekTo).toHaveBeenCalledWith(164.8, true));
    expect(mockApi.player.playVideo).toHaveBeenCalled();
  });

  test("loops back to the cue start when the loop is on", async () => {
    const user = userEvent.setup();
    render(<YouTubeMomentPlayer moment={moment} autoActivate />);
    await waitFor(() => expect(mockApi.state.onStateChange).not.toBeNull());

    await user.click(screen.getByRole("button", { name: /Loop/i }));
    await act(async () => {
      mockApi.state.onStateChange?.({ target: mockApi.player, data: 1 });
      mockApi.state.onStateChange?.({ target: mockApi.player, data: 0 });
    });

    expect(mockApi.player.seekTo).toHaveBeenLastCalledWith(164.8, true);
    expect(mockApi.player.playVideo.mock.calls.length).toBeGreaterThan(1);
    expect(screen.getByRole("button", { name: /Looping/i })).toHaveAttribute("aria-pressed", "true");
  });

  test("stops at the cue end and offers a replay when the loop is off", async () => {
    render(<YouTubeMomentPlayer moment={moment} autoActivate />);
    await waitFor(() => expect(mockApi.state.onStateChange).not.toBeNull());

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

    expect(screen.getByRole("alert")).toHaveTextContent("This video cannot play inside the app.");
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
    const user = userEvent.setup();
    const view = render(<YouTubeMomentPlayer moment={moment} autoActivate />);
    await waitFor(() => expect(mockApi.state.onStateChange).not.toBeNull());

    await user.click(screen.getByRole("button", { name: /Loop/i }));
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
