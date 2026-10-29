import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { MovementPanel, movementBuckets } from "./movement-panel";
import type { StatsMovement } from "@/types/api";

const movement: StatsMovement = {
  matrix: {
    unknown: { unknown: 0, familiar: 10, uncertain: 5, known: 5 },
    familiar: { unknown: 2, familiar: 60, uncertain: 20, known: 18 },
    uncertain: { unknown: 1, familiar: 10, uncertain: 30, known: 4 },
    known: { unknown: 0, familiar: 12, uncertain: 8, known: 5 },
  },
  allTime: { up: 62, flat: 95, down: 33, net: 29, gainedKnown: 27, lostKnown: 20 },
  weeks: [
    { startDate: "2026-08-31", isCurrent: false, up: 10, flat: 20, down: 5, net: 5, gainedKnown: 3, lostKnown: 2 },
    { startDate: "2026-09-07", isCurrent: false, up: 12, flat: 18, down: 7, net: 5, gainedKnown: 4, lostKnown: 3 },
    { startDate: "2026-09-14", isCurrent: false, up: 8, flat: 22, down: 6, net: 2, gainedKnown: 2, lostKnown: 2 },
    { startDate: "2026-09-21", isCurrent: false, up: 14, flat: 16, down: 4, net: 10, gainedKnown: 5, lostKnown: 1 },
    { startDate: "2026-09-28", isCurrent: false, up: 6, flat: 20, down: 8, net: -2, gainedKnown: 1, lostKnown: 3 },
    { startDate: "2026-10-05", isCurrent: false, up: 9, flat: 19, down: 5, net: 4, gainedKnown: 3, lostKnown: 2 },
    { startDate: "2026-10-12", isCurrent: false, up: 7, flat: 20, down: 6, net: 1, gainedKnown: 2, lostKnown: 2 },
    { startDate: "2026-10-19", isCurrent: true, up: 6, flat: 15, down: 2, net: 4, gainedKnown: 3, lostKnown: 1 },
  ],
};

const emptyMovement: StatsMovement = {
  matrix: {
    unknown: { unknown: 0, familiar: 0, uncertain: 0, known: 0 },
    familiar: { unknown: 0, familiar: 0, uncertain: 0, known: 0 },
    uncertain: { unknown: 0, familiar: 0, uncertain: 0, known: 0 },
    known: { unknown: 0, familiar: 0, uncertain: 0, known: 0 },
  },
  allTime: { up: 0, flat: 0, down: 0, net: 0, gainedKnown: 0, lostKnown: 0 },
  weeks: [],
};

afterEach(cleanup);

describe("movement panel", () => {
  test("folds the transition matrix into five move-size buckets", () => {
    expect(movementBuckets(movement.matrix).map(({ label, count }) => [label, count])).toEqual([
      ["Slipped 2+", 13],
      ["Slipped 1", 20],
      ["Stayed", 95],
      ["Climbed 1", 34],
      ["Climbed 2+", 28],
    ]);
  });

  test("shows the summary sentence and the move-size bars", () => {
    render(<MovementPanel movement={movement} />);

    expect(screen.getByText(/Across all 190 repeat reviews, 50% stayed put/)).toBeInTheDocument();
    expect(screen.getByText(/Climbs beat slips 62 to 33/)).toBeInTheDocument();
    expect(screen.getByText("How far ratings moved")).toBeInTheDocument();
    expect(screen.getByText("Climbs vs slips by week")).toBeInTheDocument();
    expect(screen.getByText("Slipped 2+")).toBeInTheDocument();
    expect(screen.getByText("Slipped 1")).toBeInTheDocument();
    expect(screen.getAllByText("Stayed").length).toBeGreaterThan(1);
    expect(screen.getByText("Climbed 1")).toBeInTheDocument();
    expect(screen.getByText("Climbed 2+")).toBeInTheDocument();
  });

  test("names the most common climb and slip", () => {
    render(<MovementPanel movement={movement} />);

    expect(screen.getByText("Familiar → Uncertain")).toBeInTheDocument();
    expect(screen.getByText("Known → Familiar")).toBeInTheDocument();
  });

  test("keeps flat reviews in the accessible weekly summary", () => {
    render(<MovementPanel movement={movement} />);

    expect(screen.getByLabelText(/6 climbed, 15 flat, 2 slipped/)).toBeInTheDocument();
  });

  test("shows an empty state before the first repeat review", () => {
    render(<MovementPanel movement={emptyMovement} />);

    expect(screen.getByText(/No repeat reviews yet/)).toBeInTheDocument();
  });
});
