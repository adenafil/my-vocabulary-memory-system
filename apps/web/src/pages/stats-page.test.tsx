import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { api } from "@/lib/api-client";
import { StatsPage } from "./stats-page";

vi.mock("@/lib/api-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api-client")>();
  return {
    ...actual,
    api: vi.fn(async () => ({ defaultWorkspace: "sessions", reviewDailyGoal: 80 })),
  };
});

const health = {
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

vi.mock("@/features/terms/term-api", () => ({
  getStatsOverview: vi.fn(async () => ({ learned: [], forgotten: [] })),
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
});

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: "/stats", Component: StatsPage }], { initialEntries: ["/stats"] });
  return render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);
}

describe("stats page", () => {
  test("no longer renders the most frequent list", async () => {
    renderPage();
    expect(await screen.findByText("Review health")).toBeInTheDocument();
    expect(screen.queryByText("Most frequent")).not.toBeInTheDocument();
  });

  test("does not repeat archive totals as stat cards", async () => {
    renderPage();
    expect(await screen.findByText("Review health")).toBeInTheDocument();
    expect(screen.queryByText("Unique terms")).not.toBeInTheDocument();
    expect(screen.queryByText("Encounters")).not.toBeInTheDocument();
    expect(screen.queryByText("Seen 2× / 3×+")).not.toBeInTheDocument();
    expect(screen.queryByText(/Inbox 1/)).not.toBeInTheDocument();
  });

  test("shows the queue split and the eligible recognition mix", async () => {
    renderPage();
    expect(await screen.findByText("1,011 ready to review")).toBeInTheDocument();
    expect(screen.getByText("1,108 reviewable")).toBeInTheDocument();
    expect(screen.getByText("700")).toBeInTheDocument();
    expect(screen.getAllByText("97").length).toBeGreaterThan(0);
    expect(screen.getAllByText("1,005").length).toBeGreaterThan(0);
  });

  test("prices each scenario and marks the goal", async () => {
    renderPage();
    expect(await screen.findByText("What each pace buys you")).toBeInTheDocument();
    expect(screen.getByText("15.5 days")).toBeInTheDocument();
    expect(screen.getByText("62 days")).toBeInTheDocument();
    expect(screen.getByText("40 min")).toBeInTheDocument();
    expect(screen.getByText("80 min")).toBeInTheDocument();
    expect(screen.getByText("Stalls")).toBeInTheDocument();
  });

  test("shows the leakage warning and the measured pace", async () => {
    renderPage();
    expect(await screen.findByText("Effort that repeats itself")).toBeInTheDocument();
    expect(screen.getByText("82")).toBeInTheDocument();
    expect(screen.getByText("8s")).toBeInTheDocument();
    expect(screen.getByText(/recognition check, not a recall/)).toBeInTheDocument();
  });

  test("saves a new daily goal", async () => {
    renderPage();
    const input = await screen.findByLabelText("Reviews per day");
    fireEvent.change(input, { target: { value: "80" } });
    fireEvent.click(screen.getByRole("button", { name: "Save goal" }));

    await waitFor(() => expect(vi.mocked(api)).toHaveBeenCalledWith("/api/v1/me/preferences", {
      method: "PATCH",
      body: JSON.stringify({ reviewDailyGoal: 80 }),
    }));
  });

  test("refuses a goal outside the supported range", async () => {
    renderPage();
    const input = await screen.findByLabelText("Reviews per day");
    fireEvent.change(input, { target: { value: "5" } });
    expect(screen.getByRole("button", { name: "Save goal" })).toBeDisabled();
  });
});
