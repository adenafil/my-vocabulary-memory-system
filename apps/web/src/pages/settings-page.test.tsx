import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, expect, test, vi } from "vitest";
import { SettingsPage } from "./settings-page";

const { mutate } = vi.hoisted(() => ({ mutate: vi.fn() }));

vi.mock("@/features/preferences/use-preferences", () => ({
  usePreferences: () => ({
    data: { defaultWorkspace: "sessions", reviewDailyGoal: 60, reviewIntervalDays: 7 },
    isPending: false,
  }),
  useUpdatePreferences: () => ({ mutate, isPending: false }),
}));

vi.mock("@/features/terms/term-api", () => ({
  getStatsReviewHealth: vi.fn(async () => ({ projection: { suggestedDailyReviews: 63 } })),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: "/settings", Component: SettingsPage }], { initialEntries: ["/settings"] });
  return render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);
}

test("shows all four sections in a vertical settings rail", () => {
  renderPage();

  const rail = screen.getByRole("tablist", { name: "Settings sections" });
  expect(rail).toHaveAttribute("aria-orientation", "vertical");
  expect(within(rail).getAllByRole("tab").map(tab => tab.textContent?.trim())).toEqual(["Review", "Notifications", "Appearance", "General"]);
});

test("shows the review goal and spacing on the review tab", async () => {
  renderPage();

  expect(await screen.findByRole("heading", { name: "60 reviews a day." })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Every term rests for 7 days." })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "7 days" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByLabelText("Custom spacing")).toHaveValue(7);
});

test("saves a preset review spacing", async () => {
  renderPage();
  const user = userEvent.setup();

  await user.click(await screen.findByRole("button", { name: "21 days" }));

  expect(mutate).toHaveBeenCalledWith({ reviewIntervalDays: 21 });
});

test("refuses a custom spacing outside 1–365 days", async () => {
  renderPage();
  const user = userEvent.setup();
  const input = await screen.findByLabelText("Custom spacing");

  await user.clear(input);
  await user.type(input, "366");

  expect(screen.getByRole("button", { name: "Save spacing" })).toBeDisabled();
});

test("saves a new daily goal", async () => {
  renderPage();
  const user = userEvent.setup();
  const input = await screen.findByLabelText("Reviews per day");

  await user.clear(input);
  await user.type(input, "80");
  await user.click(screen.getByRole("button", { name: "Save goal" }));

  expect(mutate).toHaveBeenCalledWith({ reviewDailyGoal: 80 });
});
