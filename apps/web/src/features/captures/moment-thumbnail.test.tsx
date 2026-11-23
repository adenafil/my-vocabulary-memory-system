import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { MomentTimestampBadge, YouTubeMomentThumbnail } from "./moment-thumbnail";

const moment = { videoId: "dQw4w9WgXcQ" };

afterEach(cleanup);

describe("YouTubeMomentThumbnail", () => {
  test("uses the medium still on a card", () => {
    const { container } = render(<YouTubeMomentThumbnail moment={moment} />);

    const image = container.querySelector("img");
    expect(image).toHaveAttribute("src", "https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg");
    expect(image).toHaveAttribute("loading", "lazy");
  });

  test("falls back from the HD still to the medium one and then to nothing", () => {
    const { container } = render(<YouTubeMomentThumbnail moment={moment} quality="maxresdefault" />);

    expect(container.querySelector("img")).toHaveAttribute("src", "https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg");

    fireEvent.error(container.querySelector("img")!);
    expect(container.querySelector("img")).toHaveAttribute("src", "https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg");

    fireEvent.error(container.querySelector("img")!);
    expect(container.querySelector("img")).toBeNull();
  });

  test("can load eagerly for the first feed slides", () => {
    const { container } = render(<YouTubeMomentThumbnail moment={moment} loading="eager" />);

    expect(container.querySelector("img")).toHaveAttribute("loading", "eager");
  });
});

describe("MomentTimestampBadge", () => {
  test("renders a rounded clock chip", () => {
    render(<MomentTimestampBadge timestamp="03:25" />);

    const badge = screen.getByText("03:25");
    expect(badge).toHaveClass("rounded-full");
    expect(badge).toHaveClass("tabular-nums");
  });
});
