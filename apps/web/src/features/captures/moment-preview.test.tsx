import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { MomentPreview } from "./moment-preview";

const capture = {
  sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=205s",
  sourceTitle: "A scene",
  subtitleStartMs: 205_000,
  subtitleEndMs: 206_500,
  contextText: "On y va, ensemble.",
};

afterEach(cleanup);

describe("MomentPreview", () => {
  test("uses the HD YouTube cover and the shortened start chip", () => {
    const { container } = render(<MomentPreview capture={capture} />);

    expect(container.querySelector("img")).toHaveAttribute("src", "https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg");
    expect(screen.getByText("Moment")).toBeInTheDocument();
    expect(screen.getByText("03:25")).toHaveClass("rounded-full");
    expect(screen.getByText("On y va, ensemble.")).toBeInTheDocument();
  });

  test("falls back to the medium cover before leaving the ink panel", () => {
    const { container } = render(<MomentPreview capture={capture} />);

    fireEvent.error(container.querySelector("img")!);
    expect(container.querySelector("img")).toHaveAttribute("src", "https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg");

    fireEvent.error(container.querySelector("img")!);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("Moment")).toBeInTheDocument();
    expect(screen.getByText("03:25")).toBeInTheDocument();
  });

  test("loads the first feed slides eagerly", () => {
    const { container } = render(<MomentPreview capture={capture} thumbnailPriority />);

    expect(container.querySelector("img")).toHaveAttribute("loading", "eager");
  });

  test("keeps the frame status footer", () => {
    render(<MomentPreview capture={{ ...capture, frameStatus: "queued" }} />);

    expect(screen.getByText("Frame queued")).toBeInTheDocument();
  });

  test("leaves a non-YouTube capture without a cover", () => {
    const { container } = render(<MomentPreview capture={{ ...capture, sourceUrl: "https://example.com/article" }} />);

    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("Moment")).toBeInTheDocument();
    expect(screen.getByText("03:25")).toBeInTheDocument();
  });
});
