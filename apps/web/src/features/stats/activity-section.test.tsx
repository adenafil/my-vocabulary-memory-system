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

function activityPayload(days: number, totals = { captures: 2, curated: 1, terms: 1, encounters: 3, reviews: 2 }) {
  return {
    days,
    startDate: "2026-09-13",
    endDate: "2026-10-12",
    totals,
    buckets: [
      { date: "2026-10-11", captures: 2, curated: 1, terms: 1, encounters: 1, reviews: 1 },
      { date: "2026-10-12", captures: 0, curated: 0, terms: 0, encounters: 2, reviews: 1 },
    ],
  };
}

describe("activity section", () => {
  test("defaults to the yearly heatmap", async () => {
    mockedActivity.mockImplementation(async (days: 7 | 30 | 365) => activityPayload(days));
    renderSection();
    expect(await screen.findByText("Recent activity")).toBeInTheDocument();
    await waitFor(() => expect(mockedActivity).toHaveBeenCalledWith(365));
    expect(screen.getByRole("button", { name: "1y" })).toHaveAttribute("aria-pressed", "true");
    expect(await screen.findByText("9 recorded events in the last year")).toBeInTheDocument();
  });

  test("renders totals and a GitHub-style heatmap", async () => {
    mockedActivity.mockResolvedValue(activityPayload(30));
    renderSection();
    expect(await screen.findByText("Recent activity")).toBeInTheDocument();
    expect(await screen.findByText("9 recorded events in the last year")).toBeInTheDocument();
    expect(screen.getByText("Captures")).toBeInTheDocument();
    expect(screen.getByText("New terms")).toBeInTheDocument();
    expect(screen.getByText("Reviews")).toBeInTheDocument();
    expect(await screen.findByRole("list", { name: "Daily activity" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Oct 11, 2026: 6 events/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Oct 12, 2026: 3 events/ })).toBeInTheDocument();
  });

  test("renders a horizontal strip for the 7-day range", async () => {
    mockedActivity.mockImplementation(async (days: 7 | 30 | 365) => activityPayload(days));
    renderSection();
    await userEvent.click(await screen.findByRole("button", { name: "7d" }));
    await waitFor(() => expect(mockedActivity).toHaveBeenCalledWith(7));
    expect(await screen.findByText("9 recorded events in the last 7 days")).toBeInTheDocument();
    expect(screen.getByText("Sun")).toBeInTheDocument();
  });

  test("shows a calm empty state when there is no activity", async () => {
    mockedActivity.mockResolvedValue({ days: 365, startDate: "2025-09-20", endDate: "2026-09-19", totals: { captures: 0, curated: 0, terms: 0, encounters: 0, reviews: 0 }, buckets: [] });
    renderSection();
    expect(await screen.findByText(/No activity in the last year/)).toBeInTheDocument();
  });

  test("treats terms-only activity as active", async () => {
    mockedActivity.mockResolvedValue({
      days: 30,
      startDate: "2026-09-13",
      endDate: "2026-10-12",
      totals: { captures: 0, curated: 0, terms: 2, encounters: 0, reviews: 0 },
      buckets: [{ date: "2026-10-12", captures: 0, curated: 0, terms: 2, encounters: 0, reviews: 0 }],
    });
    renderSection();
    expect(await screen.findByText("2 recorded events in the last year")).toBeInTheDocument();
    expect(screen.getByText("New terms")).toBeInTheDocument();
    expect(screen.queryByText(/No activity/)).not.toBeInTheDocument();
  });

  test("treats reviews-only activity as active", async () => {
    mockedActivity.mockResolvedValue({
      days: 30,
      startDate: "2026-09-13",
      endDate: "2026-10-12",
      totals: { captures: 0, curated: 0, terms: 0, encounters: 0, reviews: 3 },
      buckets: [{ date: "2026-10-12", captures: 0, curated: 0, terms: 0, encounters: 0, reviews: 3 }],
    });
    renderSection();
    expect(await screen.findByText("3 recorded events in the last year")).toBeInTheDocument();
    expect(screen.getByText("Reviews")).toBeInTheDocument();
    expect(screen.queryByText(/No activity/)).not.toBeInTheDocument();
  });

  test("shows an error state when the activity request fails", async () => {
    mockedActivity.mockRejectedValue(new Error("Activity unavailable"));
    renderSection();
    expect(await screen.findByText("Activity unavailable")).toBeInTheDocument();
  });

  test("switches between yearly, 7-day, and 30-day ranges", async () => {
    mockedActivity.mockImplementation(async (days: 7 | 30 | 365) => activityPayload(days));
    renderSection();
    await screen.findByText("Recent activity");
    await waitFor(() => expect(mockedActivity).toHaveBeenCalledWith(365));
    await userEvent.click(screen.getByRole("button", { name: "7d" }));
    await waitFor(() => expect(mockedActivity).toHaveBeenCalledWith(7));
    await userEvent.click(screen.getByRole("button", { name: "30d" }));
    await waitFor(() => expect(mockedActivity).toHaveBeenCalledWith(30));
    expect(await screen.findByText("9 recorded events in the last 30 days")).toBeInTheDocument();
  });
});
