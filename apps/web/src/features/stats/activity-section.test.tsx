import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ActivitySection } from "./activity-section";
import { getStatsActivity } from "@/features/terms/term-api";

vi.mock("@/features/terms/term-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/terms/term-api")>();
  return { ...actual, getStatsActivity: vi.fn() };
});

const mockedActivity = vi.mocked(getStatsActivity);

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

function renderSection() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={queryClient}><ActivitySection /></QueryClientProvider>);
}

const defaultTotals = { captures: 2, curated: 1, terms: 1, encounters: 3, reviews: 2 };

function activityPayload(days: number, totals = defaultTotals) {
  return {
    days,
    startDate: "2025-09-23",
    endDate: "2026-09-23",
    totals,
    buckets: [
      { date: "2026-09-22", captures: 2, curated: 1, terms: 1, encounters: 1, reviews: 1 },
      { date: "2026-09-23", captures: 0, curated: 0, terms: 0, encounters: 2, reviews: 1 },
    ],
  };
}

describe("activity section", () => {
  test("defaults to the 12-month heatmap with a single segmented range control", async () => {
    mockedActivity.mockImplementation(async (input) => activityPayload("days" in input ? input.days : 365));
    renderSection();
    expect(await screen.findByText("Recent activity")).toBeInTheDocument();
    await waitFor(() => expect(mockedActivity).toHaveBeenCalledWith({ days: 365 }));
    expect(screen.getByRole("button", { name: "1y" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "30d" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "7d" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Activity year")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Custom" })).not.toBeInTheDocument();
    expect(await screen.findByText("9 recorded events in the last 12 months")).toBeInTheDocument();
  });

  test("shows the total and the heatmap without per-type tiles", async () => {
    mockedActivity.mockImplementation(async (input) => activityPayload("days" in input ? input.days : 365));
    renderSection();
    expect(await screen.findByText("9 recorded events in the last 12 months")).toBeInTheDocument();
    expect(screen.queryByText("Captures")).not.toBeInTheDocument();
    expect(screen.queryByText("New terms")).not.toBeInTheDocument();
    expect(screen.queryByText("Reviews")).not.toBeInTheDocument();
    expect(await screen.findByRole("list", { name: "Daily activity" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /6 events/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /3 events/ })).toBeInTheDocument();
  });

  test("switches to the 30-day preset", async () => {
    mockedActivity.mockImplementation(async (input) => activityPayload("days" in input ? input.days : 365));
    renderSection();
    await screen.findByText("9 recorded events in the last 12 months");

    await userEvent.click(screen.getByRole("button", { name: "30d" }));
    await waitFor(() => expect(mockedActivity).toHaveBeenCalledWith({ days: 30 }));
    expect(await screen.findByText("9 recorded events in the last 30 days")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "30d" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "1y" })).toHaveAttribute("aria-pressed", "false");
  });

  test("shows a calm empty state when there is no activity", async () => {
    mockedActivity.mockResolvedValue({
      days: 365,
      startDate: "2025-09-20",
      endDate: "2026-09-19",
      totals: { captures: 0, curated: 0, terms: 0, encounters: 0, reviews: 0 },
      buckets: [],
    });
    renderSection();
    expect(await screen.findByText(/No activity in the last 12 months/)).toBeInTheDocument();
  });

  test("treats terms-only activity as active", async () => {
    mockedActivity.mockResolvedValue({
      days: 365,
      startDate: "2025-09-20",
      endDate: "2026-09-19",
      totals: { captures: 0, curated: 0, terms: 2, encounters: 0, reviews: 0 },
      buckets: [{ date: "2026-09-19", captures: 0, curated: 0, terms: 2, encounters: 0, reviews: 0 }],
    });
    renderSection();
    expect(await screen.findByText("2 recorded events in the last 12 months")).toBeInTheDocument();
    expect(screen.queryByText(/No activity/)).not.toBeInTheDocument();
  });

  test("shows an error state when the activity request fails", async () => {
    mockedActivity.mockRejectedValue(new Error("Activity unavailable"));
    renderSection();
    expect(await screen.findByText("Activity unavailable")).toBeInTheDocument();
  });
});
