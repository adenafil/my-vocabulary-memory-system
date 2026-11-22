import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { MomentPreviewProvider, useMomentPreview, type MomentPreviewTarget } from "./moment-preview-context";
import { resolveYouTubeMoment, type YouTubeMoment } from "./youtube-moment";

type PlayerProps = {
  moment: YouTubeMoment;
  paused?: boolean | undefined;
  soundOn?: boolean | undefined;
  posterUrl?: string | null | undefined;
  posterFit?: string | undefined;
  onSoundChange?: ((soundOn: boolean) => void) | undefined;
};

vi.mock("./youtube-moment-player", () => ({
  YouTubeMomentPlayer: ({ moment, paused, soundOn, posterUrl, posterFit, onSoundChange }: PlayerProps) => (
    <div
      data-testid="preview-player"
      data-video={moment.videoId}
      data-start={moment.startMs}
      data-paused={paused ? "yes" : "no"}
      data-sound={soundOn ? "on" : "off"}
      data-poster={posterUrl ?? ""}
      data-fit={posterFit}
    >
      <button type="button" onClick={() => onSoundChange?.(!soundOn)}>Toggle sound</button>
    </div>
  ),
}));

type PreviewCapture = {
  id: string;
  sourceUrl: string;
  subtitleStartMs: number;
  subtitleEndMs: number;
  imageUrl?: string | null;
};

function capture(id: string, videoId: string, startSeconds: number): PreviewCapture {
  return {
    id,
    sourceUrl: `https://www.youtube.com/watch?v=${videoId}&t=${startSeconds}s`,
    subtitleStartMs: startSeconds * 1_000,
    subtitleEndMs: startSeconds * 1_000 + 2_000,
  };
}

function PreviewCard({ item }: { item: PreviewCapture }) {
  const preview = useMomentPreview(item.id);
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const moment = useMemo(() => resolveYouTubeMoment(item)!, [item]);

  const target = useCallback((): MomentPreviewTarget | null => {
    const anchor = anchorRef.current;
    if (!anchor) return null;
    return {
      captureId: item.id,
      moment,
      posterUrl: item.imageUrl ?? `https://i.ytimg.com/vi/${moment.videoId}/mqdefault.jpg`,
      posterFit: item.imageUrl ? "contain" : "cover",
      anchor,
    };
  }, [item.id, item.imageUrl, moment]);

  useEffect(() => {
    const next = target();
    if (next) preview.register(next);
  }, [preview.register, target]);

  return <div>
    <div ref={anchorRef} data-testid={`anchor-${item.id}`} />
    <button type="button" onClick={() => {
      const next = target();
      if (next) preview.activate(next);
    }}>Activate {item.id}</button>
    <button type="button" onClick={preview.deactivate}>Deactivate {item.id}</button>
  </div>;
}

function renderPreview(items: PreviewCapture[]) {
  return render(<MomentPreviewProvider>{items.map(item => <PreviewCard key={item.id} item={item} />)}</MomentPreviewProvider>);
}

function activeLayer(): HTMLElement | null {
  return document.querySelector<HTMLElement>("[data-preview-for]");
}

afterEach(() => {
  cleanup();
  delete (navigator as Navigator & { connection?: unknown }).connection;
  vi.clearAllMocks();
});

describe("shared moment preview pool", () => {
  test("warms the first two distinct videos without showing a preview", async () => {
    renderPreview([
      capture("cap-1", "dQw4w9WgXcQ", 10),
      capture("cap-2", "dQw4w9WgXcQ", 30),
      capture("cap-3", "M7lc1UVf-VE", 5),
    ]);

    await waitFor(() => expect(document.querySelectorAll("[data-preview-slot]")).toHaveLength(2));
    expect(activeLayer()).toBeNull();
    expect(screen.getAllByTestId("preview-player")).toHaveLength(2);
    for (const player of screen.getAllByTestId("preview-player")) {
      expect(player).toHaveAttribute("data-paused", "yes");
      expect(player).toHaveAttribute("data-sound", "on");
    }
  });

  test("moves the overlay over the active card and pauses the hidden player", async () => {
    const user = userEvent.setup();
    renderPreview([capture("cap-1", "dQw4w9WgXcQ", 10), capture("cap-2", "M7lc1UVf-VE", 5)]);
    await waitFor(() => expect(document.querySelectorAll("[data-preview-slot]")).toHaveLength(2));

    const anchor = screen.getByTestId("anchor-cap-1");
    vi.spyOn(anchor, "getBoundingClientRect").mockReturnValue({
      top: 50,
      left: 20,
      width: 300,
      height: 180,
      bottom: 230,
      right: 320,
      x: 20,
      y: 50,
      toJSON: () => ({}),
    } as DOMRect);

    await user.click(screen.getByRole("button", { name: "Activate cap-1" }));

    await waitFor(() => expect(activeLayer()).toHaveAttribute("data-preview-for", "cap-1"));
    const layer = activeLayer()!;
    await waitFor(() => expect(layer.style.top).toBe("50px"));
    expect(layer.style.left).toBe("20px");
    expect(layer.style.width).toBe("300px");
    expect(layer.style.height).toBe("180px");

    const activePlayer = layer.querySelector('[data-testid="preview-player"]')!;
    expect(activePlayer).toHaveAttribute("data-paused", "no");
    const hiddenPlayer = document.querySelector('[data-preview-slot]:not([data-preview-for]) [data-testid="preview-player"]')!;
    expect(hiddenPlayer).toHaveAttribute("data-paused", "yes");
  });

  test("reuses one player when two cards share a video", async () => {
    const user = userEvent.setup();
    renderPreview([capture("cap-1", "dQw4w9WgXcQ", 10), capture("cap-2", "dQw4w9WgXcQ", 30)]);
    await waitFor(() => expect(document.querySelectorAll("[data-preview-slot]")).toHaveLength(1));

    await user.click(screen.getByRole("button", { name: "Activate cap-1" }));
    const player = await screen.findByTestId("preview-player");
    expect(player).toHaveAttribute("data-start", "9800");

    await user.click(screen.getByRole("button", { name: "Activate cap-2" }));

    await waitFor(() => expect(activeLayer()).toHaveAttribute("data-preview-for", "cap-2"));
    expect(screen.getAllByTestId("preview-player")).toHaveLength(1);
    expect(screen.getByTestId("preview-player")).toBe(player);
    expect(screen.getByTestId("preview-player")).toHaveAttribute("data-start", "29800");
  });

  test("keeps the player mounted but paused when the card releases it", async () => {
    const user = userEvent.setup();
    renderPreview([capture("cap-1", "dQw4w9WgXcQ", 10)]);
    await waitFor(() => expect(screen.getAllByTestId("preview-player")).toHaveLength(1));

    await user.click(screen.getByRole("button", { name: "Activate cap-1" }));
    await waitFor(() => expect(activeLayer()).not.toBeNull());

    await user.click(screen.getByRole("button", { name: "Deactivate cap-1" }));

    await waitFor(() => expect(activeLayer()).toBeNull());
    expect(screen.getByTestId("preview-player")).toHaveAttribute("data-paused", "yes");
  });

  test("evicts the coldest player when a third video becomes active", async () => {
    Object.defineProperty(navigator, "connection", { configurable: true, value: { saveData: true } });
    const user = userEvent.setup();
    renderPreview([
      capture("cap-1", "dQw4w9WgXcQ", 10),
      capture("cap-2", "M7lc1UVf-VE", 5),
      capture("cap-3", "aqz-KE-bpKQ", 20),
    ]);
    await waitFor(() => expect(document.querySelectorAll("[data-preview-slot]")).toHaveLength(0));

    await user.click(screen.getByRole("button", { name: "Activate cap-1" }));
    await user.click(screen.getByRole("button", { name: "Activate cap-2" }));
    await waitFor(() => expect(document.querySelectorAll("[data-preview-slot]")).toHaveLength(2));

    await user.click(screen.getByRole("button", { name: "Activate cap-3" }));

    await waitFor(() => expect(activeLayer()).toHaveAttribute("data-preview-for", "cap-3"));
    expect(document.querySelectorAll("[data-preview-slot]")).toHaveLength(2);
    expect(document.querySelector('[data-preview-slot="dQw4w9WgXcQ"]')).toBeNull();
    expect(document.querySelector('[data-preview-slot="M7lc1UVf-VE"]')).not.toBeNull();
    expect(document.querySelector('[data-preview-slot="aqz-KE-bpKQ"]')).not.toBeNull();
  });

  test("removes a deleted card's player and closes its overlay", async () => {
    const user = userEvent.setup();
    const first = capture("cap-1", "dQw4w9WgXcQ", 10);
    const second = capture("cap-2", "M7lc1UVf-VE", 5);
    const view = renderPreview([first, second]);
    await waitFor(() => expect(document.querySelectorAll("[data-preview-slot]")).toHaveLength(2));

    await user.click(screen.getByRole("button", { name: "Activate cap-1" }));
    await waitFor(() => expect(activeLayer()).toHaveAttribute("data-preview-for", "cap-1"));

    // The grid keys each card by capture id, so the surviving card keeps its
    // component instance and the removed card cleans up after itself.
    view.rerender(<MomentPreviewProvider>{[second].map(item => <PreviewCard key={item.id} item={item} />)}</MomentPreviewProvider>);

    await waitFor(() => expect(activeLayer()).toBeNull());
    expect(document.querySelector('[data-preview-slot="dQw4w9WgXcQ"]')).toBeNull();
    expect(document.querySelector('[data-preview-slot="M7lc1UVf-VE"]')).not.toBeNull();
  });

  test("restores a card's deliberate mute when it becomes active again", async () => {
    const user = userEvent.setup();
    renderPreview([capture("cap-1", "dQw4w9WgXcQ", 10), capture("cap-2", "M7lc1UVf-VE", 5)]);
    await waitFor(() => expect(document.querySelectorAll("[data-preview-slot]")).toHaveLength(2));

    await user.click(screen.getByRole("button", { name: "Activate cap-1" }));
    await waitFor(() => expect(activeLayer()).toHaveAttribute("data-preview-for", "cap-1"));
    await user.click(within(activeLayer()!).getByRole("button", { name: "Toggle sound" }));
    expect(activeLayer()!.querySelector('[data-testid="preview-player"]')).toHaveAttribute("data-sound", "off");

    await user.click(screen.getByRole("button", { name: "Activate cap-2" }));
    await waitFor(() => expect(activeLayer()).toHaveAttribute("data-preview-for", "cap-2"));
    expect(activeLayer()!.querySelector('[data-testid="preview-player"]')).toHaveAttribute("data-sound", "on");

    await user.click(screen.getByRole("button", { name: "Activate cap-1" }));
    await waitFor(() => expect(activeLayer()).toHaveAttribute("data-preview-for", "cap-1"));
    expect(activeLayer()!.querySelector('[data-testid="preview-player"]')).toHaveAttribute("data-sound", "off");
  });
});
