import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { StatsPage } from "./stats-page";

vi.mock("@/lib/api-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api-client")>();
  return {
    ...actual,
    api: vi.fn(async () => ({ defaultWorkspace: "sessions", reviewDailyGoal: 80, reviewIntervalDays: 7 })),
  };
});

const health = {
  intervalDays: 7,
  queue: {
    reviewable: 1108,
    neverReviewed: 700,
    inCooldown: 97,
    eligible: 1011,
    eligibleByRecognition: { unknown: 1005, familiar: 6, uncertain: 0, known: 0 },
  },
  pace: {
    reviewsTotal: 879,
    reviewsToday: 20,
    reviewsLast7Days: 244,
    reviewsLast30Days: 349,
    activeDaysLast30Days: 10,
    averagePerActiveDay: 34.9,
    inflowPerDay: { last7Days: 48.7, last30Days: 36.7 },
    goal: 60,
    goalMet: false,
    progressPercent: 33,
  },
  spacing: {
    medianRepeatIntervalDays: 3.4,
    medianFirstReviewLatencyHours: 48.5,
    termsReviewedOnce: 204,
    termsReviewedTwiceOrMore: 208,
    neverRepeatedPercent: 49.5,
  },
  leakage: {
    sameDayRepeats: 97,
    sameSittingRepeats: 82,
    medianSecondsPerReview: 8,
  },
  projection: {
    current: { rate: 34.9, turnaroundDays: 28.7, backlogDaysToClear: null },
    scenarios: [
      { reviewsPerDay: 60, turnaroundDays: 15.5, backlogDaysToClear: 62, minutesPerDay: 40, isGoal: true },
      { reviewsPerDay: 90, turnaroundDays: 9.3, backlogDaysToClear: 17, minutesPerDay: 60, isGoal: false },
      { reviewsPerDay: 120, turnaroundDays: 6.2, backlogDaysToClear: 9.8, minutesPerDay: 80, isGoal: false },
    ],
    suggestedDailyReviews: 63,
  },
};

const learning = {
  intervalDays: 7,
  recap: {
    current: {
      startDate: "2026-10-19",
      endDate: "2026-10-25",
      daysElapsed: 6,
      totals: { reviews: 1154, newTerms: 293, captures: 310, curated: 244, encounters: 340, sessions: 7, activeDays: 6, known: 74, up: 270, flat: 393, down: 122, gainedKnown: 144, lostKnown: 119 },
      days: [
        { date: "2026-10-19", reviews: 39, newTerms: 8, captures: 2, curated: 2, encounters: 6, sessions: 1, known: 14, up: 8, flat: 12, down: 3, gainedKnown: 4, lostKnown: 2 },
        { date: "2026-10-20", reviews: 207, newTerms: 17, captures: 107, curated: 15, encounters: 18, sessions: 2, known: 44, up: 40, flat: 60, down: 18, gainedKnown: 20, lostKnown: 12 },
        { date: "2026-10-21", reviews: 181, newTerms: 99, captures: 49, curated: 96, encounters: 122, sessions: 1, known: 13, up: 30, flat: 55, down: 20, gainedKnown: 10, lostKnown: 14 },
        { date: "2026-10-22", reviews: 501, newTerms: 56, captures: 0, curated: 45, encounters: 63, sessions: 1, known: 2, up: 80, flat: 150, down: 40, gainedKnown: 50, lostKnown: 45 },
        { date: "2026-10-23", reviews: 152, newTerms: 65, captures: 83, curated: 54, encounters: 78, sessions: 1, known: 0, up: 60, flat: 80, down: 22, gainedKnown: 35, lostKnown: 28 },
        { date: "2026-10-24", reviews: 74, newTerms: 48, captures: 69, curated: 32, encounters: 53, sessions: 1, known: 1, up: 52, flat: 36, down: 19, gainedKnown: 25, lostKnown: 18 },
        { date: "2026-10-25", reviews: 0, newTerms: 0, captures: 0, curated: 0, encounters: 0, sessions: 0, known: 0, up: 0, flat: 0, down: 0, gainedKnown: 0, lostKnown: 0 },
      ],
    },
    previous: {
      startDate: "2026-10-12",
      endDate: "2026-10-18",
      daysElapsed: 7,
      totals: { reviews: 183, newTerms: 91, captures: 37, curated: 30, encounters: 47, sessions: 7, activeDays: 7, known: 1, up: 18, flat: 25, down: 11, gainedKnown: 3, lostKnown: 2 },
      days: [
        { date: "2026-10-12", reviews: 10, newTerms: 5, captures: 2, curated: 1, encounters: 3, sessions: 1, known: 0, up: 1, flat: 2, down: 1, gainedKnown: 0, lostKnown: 0 },
        { date: "2026-10-13", reviews: 20, newTerms: 10, captures: 4, curated: 3, encounters: 5, sessions: 1, known: 0, up: 2, flat: 3, down: 1, gainedKnown: 0, lostKnown: 0 },
        { date: "2026-10-14", reviews: 30, newTerms: 15, captures: 6, curated: 5, encounters: 8, sessions: 1, known: 0, up: 3, flat: 4, down: 2, gainedKnown: 1, lostKnown: 1 },
        { date: "2026-10-15", reviews: 40, newTerms: 20, captures: 8, curated: 7, encounters: 10, sessions: 1, known: 1, up: 4, flat: 5, down: 2, gainedKnown: 1, lostKnown: 1 },
        { date: "2026-10-16", reviews: 50, newTerms: 25, captures: 10, curated: 9, encounters: 12, sessions: 1, known: 0, up: 5, flat: 6, down: 3, gainedKnown: 1, lostKnown: 0 },
        { date: "2026-10-17", reviews: 20, newTerms: 10, captures: 4, curated: 3, encounters: 5, sessions: 1, known: 0, up: 2, flat: 3, down: 1, gainedKnown: 0, lostKnown: 0 },
        { date: "2026-10-18", reviews: 13, newTerms: 6, captures: 3, curated: 2, encounters: 4, sessions: 1, known: 0, up: 1, flat: 2, down: 1, gainedKnown: 0, lostKnown: 0 },
      ],
    },
  },
  streak: { current: 6, longest: 9, activeDaysThisWeek: 6, lastActiveDate: "2026-10-24" },
  forecast: {
    neverReviewed: 235,
    overdue: 658,
    dueToday: 165,
    readyNow: 893,
    days: [
      { date: "2026-10-24", due: 165, isToday: true },
      { date: "2026-10-25", due: 501, isToday: false },
      { date: "2026-10-26", due: 152, isToday: false },
      { date: "2026-10-27", due: 74, isToday: false },
      { date: "2026-10-28", due: 0, isToday: false },
      { date: "2026-10-29", due: 0, isToday: false },
      { date: "2026-10-30", due: 0, isToday: false },
    ],
  },
  movement: {
    matrix: {
      unknown: { unknown: 3, familiar: 12, uncertain: 4, known: 7 },
      familiar: { unknown: 2, familiar: 323, uncertain: 110, known: 123 },
      uncertain: { unknown: 1, familiar: 0, uncertain: 47, known: 14 },
      known: { unknown: 0, familiar: 92, uncertain: 27, known: 20 },
    },
    allTime: { up: 270, flat: 393, down: 122, net: 148, gainedKnown: 144, lostKnown: 119 },
    weeks: [
      { startDate: "2026-08-31", isCurrent: false, up: 10, flat: 20, down: 5, net: 5, gainedKnown: 3, lostKnown: 2 },
      { startDate: "2026-09-07", isCurrent: false, up: 20, flat: 30, down: 8, net: 12, gainedKnown: 6, lostKnown: 4 },
      { startDate: "2026-09-14", isCurrent: false, up: 15, flat: 25, down: 10, net: 5, gainedKnown: 4, lostKnown: 6 },
      { startDate: "2026-09-21", isCurrent: false, up: 30, flat: 40, down: 12, net: 18, gainedKnown: 9, lostKnown: 5 },
      { startDate: "2026-09-28", isCurrent: false, up: 8, flat: 18, down: 6, net: 2, gainedKnown: 2, lostKnown: 3 },
      { startDate: "2026-10-05", isCurrent: false, up: 40, flat: 30, down: 20, net: 20, gainedKnown: 5, lostKnown: 3 },
      { startDate: "2026-10-12", isCurrent: false, up: 18, flat: 25, down: 11, net: 7, gainedKnown: 3, lostKnown: 2 },
      { startDate: "2026-10-19", isCurrent: true, up: 270, flat: 393, down: 122, net: 148, gainedKnown: 144, lostKnown: 119 },
    ],
  },
  hours: Array.from({ length: 24 }, (_, hour) => ({ hour, reviews: hour === 12 ? 202 : hour === 16 ? 166 : hour === 9 ? 95 : hour === 1 ? 87 : 0 })),
};

vi.mock("@/features/terms/term-api", () => ({
  getStatsOverview: vi.fn(async () => ({
    learned: Array.from({ length: 10 }, (_, index) => ({ term: { id: `learned-${index}`, canonicalForm: `learned word ${index + 1}` } })),
    forgotten: [
      { term: { id: "slipping-1", canonicalForm: "shaky word one" } },
      { term: { id: "slipping-2", canonicalForm: "shaky word two" } },
    ],
  })),
  getStatsLearning: vi.fn(async () => learning),
  getStatsActivity: vi.fn(async () => ({
    days: 365,
    startDate: "2025-09-23",
    endDate: "2026-09-23",
    totals: { captures: 0, curated: 0, terms: 0, encounters: 0, reviews: 0 },
    buckets: [],
  })),
  getStatsActivityYears: vi.fn(async () => ({ years: [2026, 2025] })),
  getStatsReviewHealth: vi.fn(async () => health),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

/** Radix measures its popper content with ResizeObserver, which jsdom lacks. */
class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: "/stats", Component: StatsPage }], { initialEntries: ["/stats"] });
  return render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);
}

async function openDetail() {
  await userEvent.click(await screen.findByRole("button", { name: /Detail & trends/ }));
}

describe("stats page", () => {
  test("no longer renders the most frequent list", async () => {
    renderPage();
    expect(await screen.findByRole("heading", { name: "This week" })).toBeInTheDocument();
    expect(screen.queryByText("Most frequent")).not.toBeInTheDocument();
  });

  test("does not repeat archive totals as stat cards", async () => {
    renderPage();
    expect(await screen.findByRole("heading", { name: "This week" })).toBeInTheDocument();
    expect(screen.queryByText("Unique terms")).not.toBeInTheDocument();
    expect(screen.queryByText("Seen 2× / 3×+")).not.toBeInTheDocument();
    expect(screen.queryByText(/Inbox 1/)).not.toBeInTheDocument();
  });

  test("shows this week as one summary sentence with the streak", async () => {
    renderPage();
    expect(await screen.findByRole("heading", { name: "This week" })).toBeInTheDocument();
    expect(screen.getByText("6-day streak")).toBeInTheDocument();
    expect(screen.getByText(/1,154 reviews this week so far/)).toBeInTheDocument();
    expect(screen.getByText(/up 984 from the same point last week/)).toBeInTheDocument();
    expect(screen.getByText(/active on 6 of 6 days/)).toBeInTheDocument();
  });

  test("keeps the detail panels collapsed by default", async () => {
    renderPage();
    expect(await screen.findByRole("heading", { name: "This week" })).toBeInTheDocument();
    expect(screen.queryByText("What each pace buys you")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "How ratings move" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Coming due" })).not.toBeInTheDocument();
  });

  test("shows the ready-to-review panel with today's goal and a review CTA", async () => {
    renderPage();
    expect(await screen.findByText("1,011 ready to review")).toBeInTheDocument();
    expect(screen.getByText(/20 \/ 60 reviews today/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Start a review session" })).toHaveAttribute("href", "/review");
    expect(screen.getByRole("link", { name: "Adjust goal in Settings" })).toHaveAttribute("href", "/settings");
  });

  test("previews slipping and learned words near the top", async () => {
    renderPage();
    const watch = await screen.findByRole("region", { name: "Words to watch" });
    expect(await within(watch).findByText("shaky word one")).toBeInTheDocument();
    expect(within(watch).getByRole("link", { name: "Review shaky terms" })).toHaveAttribute("href", "/review?recognition=familiar,uncertain,unknown");
    expect(within(watch).getByText("learned word 1")).toBeInTheDocument();
    expect(within(watch).queryByText("learned word 9")).not.toBeInTheDocument();
    expect(within(watch).getByText("+2 more")).toBeInTheDocument();
  });

  test("shows the due forecast inside the detail disclosure", async () => {
    renderPage();
    await openDetail();
    const forecast = await screen.findByRole("region", { name: "Coming due" });
    expect(within(forecast).getByText("893")).toBeInTheDocument();
    expect(within(forecast).getByText("501")).toBeInTheDocument();
  });

  test("shows the rating movement spread and the weekly climb/slip trend", async () => {
    renderPage();
    await openDetail();
    const movement = await screen.findByRole("region", { name: "How ratings move" });
    expect(within(movement).getByText("How far ratings moved")).toBeInTheDocument();
    expect(within(movement).getByText("Climbs vs slips by week")).toBeInTheDocument();
    expect(within(movement).getAllByText("Climbed").length).toBeGreaterThan(0);
    expect(within(movement).getAllByText("Slipped").length).toBeGreaterThan(0);
    expect(within(movement).getByText("Reached known")).toBeInTheDocument();
  });

  test("explains a jargon label when its hint is tapped", async () => {
    vi.stubGlobal("ResizeObserver", MockResizeObserver);
    renderPage();
    await openDetail();
    await screen.findByRole("region", { name: "How ratings move" });

    await userEvent.click(screen.getByRole("button", { name: "What is How far ratings moved?" }));

    expect(await screen.findByText(/The bars group those comparisons by how far the rating moved/)).toBeInTheDocument();
  });

  test("shows the queue split and the eligible recognition mix in detail", async () => {
    renderPage();
    expect(await screen.findByText("1,011 ready to review")).toBeInTheDocument();
    await openDetail();
    const reviewHealth = await screen.findByRole("region", { name: "Review health" });
    expect(within(reviewHealth).getByText("1,108 reviewable")).toBeInTheDocument();
    expect(within(reviewHealth).getByText("700")).toBeInTheDocument();
    expect(within(reviewHealth).getAllByText("97").length).toBeGreaterThan(0);
    expect(within(reviewHealth).getAllByText("1,005").length).toBeGreaterThan(0);
  });

  test("makes the scrollable projection table a named, focusable region", async () => {
    renderPage();
    await openDetail();
    const region = await screen.findByRole("region", { name: /Queue turnaround and backlog projection/i });
    expect(region).toHaveAttribute("tabindex", "0");
    expect(within(region).getByRole("table")).toBeInTheDocument();
  });

  test("prices each scenario and marks the goal", async () => {
    renderPage();
    await openDetail();
    expect(await screen.findByText("What each pace buys you")).toBeInTheDocument();
    expect(screen.getByText("15.5 days")).toBeInTheDocument();
    expect(screen.getByText("62 days")).toBeInTheDocument();
    expect(screen.getByText("40 min")).toBeInTheDocument();
    expect(screen.getByText("80 min")).toBeInTheDocument();
    expect(screen.getByText("Stalls")).toBeInTheDocument();
  });

  test("shows the leakage warning and the measured pace", async () => {
    renderPage();
    await openDetail();
    expect(await screen.findByText("Effort that repeats itself")).toBeInTheDocument();
    expect(screen.getByText("82")).toBeInTheDocument();
    expect(screen.getByText("8s")).toBeInTheDocument();
    expect(screen.getByText(/recognition check, not a recall/)).toBeInTheDocument();
  });

  test("shows the daily goal read-only and points to Settings", async () => {
    renderPage();
    expect(await screen.findByText(/20 \/ 60 reviews today/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Adjust goal in Settings" })).toHaveAttribute("href", "/settings");
    expect(screen.queryByLabelText("Reviews per day")).not.toBeInTheDocument();
  });

  test("shows the configured review spacing", async () => {
    renderPage();
    await openDetail();
    expect(await screen.findByText("Reviewed in the last 7 days")).toBeInTheDocument();
    expect(screen.getByText(/Scheduled by the 7-day review spacing/)).toBeInTheDocument();
  });
});
