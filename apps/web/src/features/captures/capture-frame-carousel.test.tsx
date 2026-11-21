import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { CaptureFrame } from "@/types/api";
import { CaptureFrameCarousel } from "./capture-frame-carousel";

function frame(id: string, overrides: Partial<CaptureFrame> = {}): CaptureFrame {
  return {
    id,
    isPrimary: false,
    sourceCaptureId: `source-${id}`,
    imageUrl: `https://cdn.example/${id}.webp`,
    mimeType: "image/webp",
    width: 640,
    height: 360,
    subtitleStartMs: null,
    subtitleEndMs: null,
    contextText: null,
    sourceUrl: null,
    ...overrides,
  };
}

const frames = [
  frame("primary", { isPrimary: true, subtitleStartMs: 3_000, subtitleEndMs: 4_000, contextText: "The target line." }),
  frame("second", { subtitleStartMs: 1_000, subtitleEndMs: 2_000, contextText: "I ran into an old friend." }),
  frame("third", { subtitleStartMs: 5_000, subtitleEndMs: 6_000, contextText: "Another run into." }),
];

afterEach(cleanup);

describe("capture frame carousel", () => {
  test("opens on the encounter's frame and steps through the rest", async () => {
    const user = userEvent.setup();
    render(<CaptureFrameCarousel frames={frames} initialFrameId="second" fallbackImageUrl={null} alt="Saved screenshot" />);

    expect(document.querySelector("img")).toHaveAttribute("src", "https://cdn.example/second.webp");
    expect(screen.getByText("2 / 3")).toBeInTheDocument();
    expect(screen.getByText("00:00:01–00:00:02")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Next frame" }));
    expect(document.querySelector("img")).toHaveAttribute("src", "https://cdn.example/third.webp");

    await user.click(screen.getByRole("button", { name: "Back to this term's frame" }));
    expect(document.querySelector("img")).toHaveAttribute("src", "https://cdn.example/second.webp");
  });

  test("moves with arrow keys when the frame area has focus", () => {
    render(<CaptureFrameCarousel frames={frames} initialFrameId="second" fallbackImageUrl={null} alt="Saved screenshot" />);
    const region = screen.getByRole("region", { name: "Capture frames, 3 available" });

    fireEvent.keyDown(region, { key: "ArrowRight" });
    expect(document.querySelector("img")).toHaveAttribute("src", "https://cdn.example/third.webp");
    fireEvent.keyDown(region, { key: "ArrowLeft" });
    expect(document.querySelector("img")).toHaveAttribute("src", "https://cdn.example/second.webp");
  });

  test("falls back to the display image for an unmerged capture", () => {
    render(<CaptureFrameCarousel frames={[]} fallbackImageUrl="https://cdn.example/display.webp" alt="Saved screenshot" />);

    expect(document.querySelector("img")).toHaveAttribute("src", "https://cdn.example/display.webp");
    expect(screen.queryByText(/\d+ \/ \d+/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next frame" })).not.toBeInTheDocument();
  });

  test("opens the viewer on the active frame", async () => {
    const user = userEvent.setup();
    const onOpenViewer = vi.fn();
    render(
      <CaptureFrameCarousel
        frames={frames}
        initialFrameId="second"
        fallbackImageUrl={null}
        alt="Saved screenshot"
        onOpenViewer={onOpenViewer}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Open image viewer" }));
    expect(onOpenViewer).toHaveBeenCalledWith({
      src: "https://cdn.example/second.webp",
      alt: "Saved screenshot — frame 2 of 3",
      trigger: expect.any(HTMLElement),
    });
  });
});
