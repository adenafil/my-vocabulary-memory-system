import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { ActivityHeatmap } from "./activity-heatmap";

afterEach(() => {
  cleanup();
});

const buckets = [
  { date: "2026-10-12", captures: 0, curated: 0, terms: 2, encounters: 0, reviews: 0 },
  { date: "2026-10-13", captures: 0, curated: 0, terms: 0, encounters: 0, reviews: 3 },
  { date: "2026-10-14", captures: 0, curated: 0, terms: 0, encounters: 0, reviews: 0 },
];

describe("activity heatmap", () => {
  test("gives terms-only and reviews-only days nonzero intensity with full labels", () => {
    render(<ActivityHeatmap buckets={buckets} days={7} />);

    const termsDay = screen.getByRole("img", { name: /Oct 12, 2026: 2 events/ });
    expect(termsDay.getAttribute("aria-label")).toContain("0 captures · 0 curated · 2 terms · 0 encounters · 0 reviews");
    expect(termsDay.className).not.toContain("bg-muted");

    const reviewsDay = screen.getByRole("img", { name: /Oct 13, 2026: 3 events/ });
    expect(reviewsDay.getAttribute("aria-label")).toContain("0 captures · 0 curated · 0 terms · 0 encounters · 3 reviews");
    expect(reviewsDay.className).not.toContain("bg-muted");
  });

  test("announces inactive days as having no activity", () => {
    render(<ActivityHeatmap buckets={buckets} days={7} />);

    expect(screen.getByRole("img", { name: "No activity on Oct 14, 2026" })).toBeInTheDocument();
  });
});
