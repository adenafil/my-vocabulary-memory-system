import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ActivitySection } from "./activity-section";
import { getStatsActivity, getStatsActivityYears } from "@/features/terms/term-api";

vi.mock("@/features/terms/term-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/terms/term-api")>();
  return { ...actual, getStatsActivity: vi.fn(), getStatsActivityYears: vi.fn() };
});

const mockedActivity = vi.mocked(getStatsActivity);
const mockedYears = vi.mocked(getStatsActivityYears);
const DAY_MS = 86_400_000;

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
  const endDate = "2026-10-12";
  const startDate = new Date(Date.parse(endDate) - (days - 1) * DAY_MS).toISOString().slice(0, 10);
  return {
    days,
    startDate,
    endDate,
    totals,
    buckets: [
      { date: "2026-10-11", captures: 2, curated: 1, terms: 1, encounters: 1, reviews: 1 },
      { date: "2026-10-12", captures: 0, curated: 0, terms: 0, encounters: 2, reviews: 1 },
    ],
  };
}

function rangePayload(start: string, end: string) {
  return {
    days: Math.round((Date.parse(end) - Date.parse(start)) / DAY_MS) + 1,
    startDate: start,
    endDate: end,
    totals: defaultTotals,
    buckets: [{ date: end, captures: 2, curated: 1, terms: 1, encounters: 3, reviews: 2 }],
  };
}

beforeEach(() => {
  mockedYears.mockResolvedValue({ years: [2026, 2025, 2024] });
  mockedActivity.mockImplementation(async (input) => "days" in input ? activityPayload(input.days) : rangePayload(input.start, input.end));
});

describe("activity section", () => {
  test("defaults to the 12-month heatmap", async () => {
    renderSection();
    expect(await screen.findByText("Recent activity")).toBeInTheDocument();
    await waitFor(() => expect(mockedActivity).toHaveBeenCalledWith({ days: 365 }));
    expect(screen.getByRole("button", { name: "1y" })).toHaveAttribute("aria-pressed", "true");
    expect(await screen.findByText("9 recorded events in the last 12 months")).toBeInTheDocument();
  });

  test("renders totals and a GitHub-style heatmap", async () => {
    renderSection();
    expect(await screen.findByText("9 recorded events in the last 12 months")).toBeInTheDocument();
    expect(screen.getByText("Captures")).toBeInTheDocument();
    expect(screen.getByText("New terms")).toBeInTheDocument();
    expect(screen.getByText("Reviews")).toBeInTheDocument();
    expect(await screen.findByRole("list", { name: "Daily activity" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Oct 11, 2026: 6 events/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Oct 12, 2026: 3 events/ })).toBeInTheDocument();
  });

  test("renders a horizontal strip for the 7-day range", async () => {
    renderSection();
    await userEvent.click(await screen.findByRole("button", { name: "7d" }));
    await waitFor(() => expect(mockedActivity).toHaveBeenCalledWith({ days: 7 }));
    expect(await screen.findByText("9 recorded events in the last 7 days")).toBeInTheDocument();
    expect(screen.getByText("Sun")).toBeInTheDocument();
  });

  test("selects a calendar year as a separate control", async () => {
    renderSection();
    const select = await screen.findByLabelText("Activity year");
    await waitFor(() => expect(select).not.toBeDisabled());

    await userEvent.selectOptions(select, "2024");
    await waitFor(() => expect(mockedActivity).toHaveBeenCalledWith({ start: "2024-01-01", end: "2024-12-31" }));
    expect(await screen.findByText("9 recorded events in 2024")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "1y" })).toHaveAttribute("aria-pressed", "false");
  });

  test("applies a custom date range across years", async () => {
    renderSection();
    await screen.findByText("9 recorded events in the last 12 months");

    await userEvent.click(screen.getByRole("button", { name: "Custom" }));
    const from = screen.getByLabelText("From");
    const to = screen.getByLabelText("To");
    fireEvent.change(from, { target: { value: "2024-01-01" } });
    fireEvent.change(to, { target: { value: "2025-06-30" } });
    await userEvent.click(screen.getByRole("button", { name: "Apply" }));

    await waitFor(() => expect(mockedActivity).toHaveBeenCalledWith({ start: "2024-01-01", end: "2025-06-30" }));
    expect(await screen.findByText("9 recorded events from Jan 1, 2024 to Jun 30, 2025")).toBeInTheDocument();
    expect(screen.queryByLabelText("From")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Custom" })).toHaveAttribute("aria-expanded", "false");
  });

  test("validates a custom range before applying it", async () => {
    renderSection();
    await screen.findByText("9 recorded events in the last 12 months");

    await userEvent.click(screen.getByRole("button", { name: "Custom" }));
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2024-12-31" } });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2024-01-01" } });

    expect(screen.getByRole("alert")).toHaveTextContent("The start date must be before the end date.");
    expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled();
    expect(mockedActivity).not.toHaveBeenCalledWith({ start: "2024-12-31", end: "2024-01-01" });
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
    expect(screen.getByText("New terms")).toBeInTheDocument();
    expect(screen.queryByText(/No activity/)).not.toBeInTheDocument();
  });

  test("treats reviews-only activity as active", async () => {
    mockedActivity.mockResolvedValue({
      days: 365,
      startDate: "2025-09-20",
      endDate: "2026-09-19",
      totals: { captures: 0, curated: 0, terms: 0, encounters: 0, reviews: 3 },
      buckets: [{ date: "2026-09-19", captures: 0, curated: 0, terms: 0, encounters: 0, reviews: 3 }],
    });
    renderSection();
    expect(await screen.findByText("3 recorded events in the last 12 months")).toBeInTheDocument();
    expect(screen.getByText("Reviews")).toBeInTheDocument();
    expect(screen.queryByText(/No activity/)).not.toBeInTheDocument();
  });

  test("shows an error state when the activity request fails", async () => {
    mockedActivity.mockRejectedValue(new Error("Activity unavailable"));
    renderSection();
    expect(await screen.findByText("Activity unavailable")).toBeInTheDocument();
  });

  test("switches between 7-day and 30-day presets", async () => {
    renderSection();
    await screen.findByText("Recent activity");
    await waitFor(() => expect(mockedActivity).toHaveBeenCalledWith({ days: 365 }));

    await userEvent.click(screen.getByRole("button", { name: "7d" }));
    await waitFor(() => expect(mockedActivity).toHaveBeenCalledWith({ days: 7 }));

    await userEvent.click(screen.getByRole("button", { name: "30d" }));
    await waitFor(() => expect(mockedActivity).toHaveBeenCalledWith({ days: 30 }));
    expect(await screen.findByText("9 recorded events in the last 30 days")).toBeInTheDocument();
  });
});
