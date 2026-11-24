import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { MomentPlayButton } from "./moment-play-dialog";

const mockApi = vi.hoisted(() => {
  const player = {
    destroy: vi.fn(),
    getCurrentTime: vi.fn(() => 0),
    pauseVideo: vi.fn(),
    playVideo: vi.fn(),
    seekTo: vi.fn(),
    setPlaybackRate: vi.fn(),
  };

  class MockPlayer {
    destroy = player.destroy;
    getCurrentTime = player.getCurrentTime;
    pauseVideo = player.pauseVideo;
    playVideo = player.playVideo;
    seekTo = player.seekTo;
    setPlaybackRate = player.setPlaybackRate;

    constructor(_element: HTMLElement, options: { events?: { onReady?: (event: { target: MockPlayer }) => void } }) {
      options.events?.onReady?.({ target: this });
    }
  }

  return {
    player,
    load: vi.fn(async () => ({
      Player: MockPlayer,
      PlayerState: { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 },
    })),
  };
});

vi.mock("./youtube-iframe-api", () => ({ loadYouTubeIframeApi: mockApi.load }));

const youtubeCapture = {
  sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=90s",
  sourceTitle: "A useful scene",
  sourceDetail: "A channel",
  subtitleStartMs: 90_000,
  subtitleEndMs: 91_500,
  imageUrl: "https://cdn.example/frame.webp",
  contextText: "You have to see this.",
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("MomentPlayButton", () => {
  test("renders nothing for a capture that is not on YouTube", () => {
    const { container } = render(<MomentPlayButton capture={{ sourceUrl: "https://example.com/article", subtitleStartMs: 1_000, subtitleEndMs: 2_000 }} />);

    expect(container).toBeEmptyDOMElement();
  });

  test("renders nothing when the capture has no source link", () => {
    const { container } = render(<MomentPlayButton capture={{ sourceUrl: null }} />);

    expect(container).toBeEmptyDOMElement();
  });

  test("opens a dialog that plays the saved cue", async () => {
    const user = userEvent.setup();
    render(<MomentPlayButton capture={youtubeCapture} label="Hear it" />);

    await user.click(screen.getByRole("button", { name: "Hear it" }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Hear this moment.")).toBeInTheDocument();
    expect(within(dialog).getByText(/starts at the saved subtitle cue/i)).toBeInTheDocument();

    await waitFor(() => expect(document.querySelector("iframe")).not.toBeNull());
    const iframe = document.querySelector("iframe")!;
    expect(iframe.getAttribute("src")).toContain("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(iframe.getAttribute("src")).toContain("start=89");
    // The JS API owns the cue end; the iframe must not keep a stale end that
    // would outlive a later seek if this player is reused.
    expect(iframe.getAttribute("src")).not.toContain("end=");
    expect(mockApi.load).toHaveBeenCalled();

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  test("uses the saved timestamp copy when the capture has no subtitle cue", async () => {
    const user = userEvent.setup();
    render(<MomentPlayButton capture={{ ...youtubeCapture, subtitleStartMs: null, subtitleEndMs: null }} />);

    await user.click(screen.getByRole("button", { name: "Play moment" }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/starts at the saved timestamp/i)).toBeInTheDocument();
  });

  test("uses the YouTube cover as the poster when no still has been generated", async () => {
    const user = userEvent.setup();
    render(<MomentPlayButton capture={{ ...youtubeCapture, imageUrl: null }} />);

    await user.click(screen.getByRole("button", { name: "Play moment" }));
    await waitFor(() => expect(document.querySelector("iframe")).not.toBeNull());

    const poster = document.querySelector("img");
    expect(poster).toHaveAttribute("src", "https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg");
    expect(poster).toHaveClass("object-cover");

    fireEvent.error(poster!);
    expect(document.querySelector("img")).toHaveAttribute("src", "https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg");
  });
});
