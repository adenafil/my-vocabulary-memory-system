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

function activityPayload(days: number, totals = { uploads: 2, curated: 1, encounters: 3 }) {
  return {
    days,
    startDate: "2026-09-13",
    endDate: "2026-09-19",
    totals,
    buckets: [
      { date: "2026-09-18", uploads: 2, curated: 1, encounters: 1 },
      { date: "2026-09-19", uploads: 0, curated: 0, encounters: 2 },
    ],
  };
}

describe("activity section", () => {
  test("renders totals and daily buckets", async () => {
    mockedActivity.mockResolvedValue(activityPayload(30));
    renderSection();
    expect(await screen.findByText("Recent activity")).toBeInTheDocument();
    expect(await screen.findByText("2 uploads · 1 curated · 1 encounters")).toBeInTheDocument();
    expect(screen.getByText("Uploads")).toBeInTheDocument();
  });

  test("shows a calm empty state when there is no activity", async () => {
    mockedActivity.mockResolvedValue({ days: 7, startDate: "2026-09-13", endDate: "2026-09-19", totals: { uploads: 0, curated: 0, encounters: 0 }, buckets: [] });
    renderSection();
    expect(await screen.findByText(/No activity in the last 30 days/)).toBeInTheDocument();
  });

  test("shows an error state when the activity request fails", async () => {
    mockedActivity.mockRejectedValue(new Error("Activity unavailable"));
    renderSection();
    expect(await screen.findByText("Activity unavailable")).toBeInTheDocument();
  });

  test("switches between 7-day and 30-day ranges", async () => {
    mockedActivity.mockImplementation(async (days: 7 | 30) => activityPayload(days));
    renderSection();
    await screen.findByText("Recent activity");
    await waitFor(() => expect(mockedActivity).toHaveBeenCalledWith(30));
    await userEvent.click(screen.getByRole("button", { name: "7d" }));
    await waitFor(() => expect(mockedActivity).toHaveBeenCalledWith(7));
  });
});
