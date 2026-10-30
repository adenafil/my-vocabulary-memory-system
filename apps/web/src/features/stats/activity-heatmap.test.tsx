import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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

    const termsDay = screen.getByRole("button", { name: /Oct 12, 2026: 2 events/ });
    expect(termsDay.getAttribute("aria-label")).toContain("0 captures · 0 curated · 2 terms · 0 encounters · 0 reviews");
    expect(termsDay).toHaveAttribute("data-level", "3");

    const reviewsDay = screen.getByRole("button", { name: /Oct 13, 2026: 3 events/ });
    expect(reviewsDay.getAttribute("aria-label")).toContain("0 captures · 0 curated · 0 terms · 0 encounters · 3 reviews");
    expect(reviewsDay).toHaveAttribute("data-level", "4");
  });

  test("announces inactive days as having no activity", () => {
    render(<ActivityHeatmap buckets={buckets} days={7} />);

    expect(screen.getByRole("button", { name: "No activity on Oct 14, 2026" })).toHaveAttribute("data-level", "0");
  });

  test("renders five legend swatches for the shared intensity levels", () => {
    render(<ActivityHeatmap buckets={buckets} days={7} />);

    const swatches = [...document.querySelectorAll(".activity-heatmap-swatch")];
    expect(swatches).toHaveLength(5);
    expect(swatches.map((swatch) => swatch.getAttribute("data-level"))).toEqual(["0", "1", "2", "3", "4"]);
  });

  test("shows and pins day details when a cell is tapped", async () => {
    const user = userEvent.setup();
    render(<ActivityHeatmap buckets={buckets} days={7} />);

    expect(screen.getByText("Select a day for details")).toBeInTheDocument();
    const termsDay = screen.getByRole("button", { name: /Oct 12, 2026: 2 events/ });
    await user.click(termsDay);

    expect(termsDay).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("status")).toHaveTextContent("Oct 12, 2026 · 2 events");
    expect(screen.getByRole("status")).toHaveTextContent("0 captures · 0 curated · 2 terms · 0 encounters · 0 reviews");
  });

  test("adds a year band to a multi-year heatmap", () => {
    const multiYear = Array.from({ length: 16 }, (_, index) => {
      const date = new Date(Date.parse("2024-12-22T00:00:00Z") + index * 86_400_000).toISOString().slice(0, 10);
      return { date, captures: 0, curated: 0, terms: 0, encounters: 0, reviews: 0 };
    });
    render(<ActivityHeatmap buckets={multiYear} days={16} rangeKey="2024-12-22:2025-01-06" />);

    expect(screen.getByText("2024")).toBeInTheDocument();
    expect(screen.getByText("2025")).toBeInTheDocument();
  });

  test("previews with hover and supports arrow-key navigation from one tab stop", async () => {
    render(<ActivityHeatmap buckets={buckets} days={7} />);

    const latestDay = screen.getByRole("button", { name: "No activity on Oct 14, 2026" });
    const reviewsDay = screen.getByRole("button", { name: /Oct 13, 2026: 3 events/ });
    expect(latestDay).toHaveAttribute("tabindex", "0");
    expect(reviewsDay).toHaveAttribute("tabindex", "-1");

    fireEvent.mouseEnter(reviewsDay);
    expect(screen.getByRole("status")).toHaveTextContent("Oct 13, 2026 · 3 events");
    fireEvent.mouseLeave(reviewsDay);
    expect(screen.getByText("Select a day for details")).toBeInTheDocument();

    latestDay.focus();
    fireEvent.keyDown(latestDay, { key: "ArrowLeft" });
    await waitFor(() => expect(reviewsDay).toHaveFocus());
  });
});
