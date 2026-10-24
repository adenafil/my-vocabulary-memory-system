import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { NotificationState } from "@/types/api";
import {
  getNotificationState,
  sendTestNotification,
  updateNotificationSettings,
} from "./notification-api";
import { currentPushSubscription, repairRotatedSubscription, subscribeCurrentDevice } from "./push-client";
import { ReviewCardsPanel } from "./review-cards-panel";

vi.mock("./notification-api", () => ({
  getNotificationState: vi.fn(),
  updateNotificationSettings: vi.fn(),
  sendTestNotification: vi.fn(async () => ({ sent: 1, failed: 0 })),
  pauseNotifications: vi.fn(),
}));
vi.mock("./push-client", () => ({
  currentPushSubscription: vi.fn(async () => null),
  getPushAvailability: vi.fn(() => "supported"),
  repairRotatedSubscription: vi.fn(async () => false),
  subscribeCurrentDevice: vi.fn(async () => ({ endpoint: "https://push.example/one", permission: "granted" })),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const disabled: NotificationState = {
  supported: true,
  vapidPublicKey: "vapid-public-key",
  settings: {
    enabled: false,
    intervalMinutes: 5,
    quietHours: { start: 1_380, end: 360 },
    showImage: true,
    vagueNotifications: false,
    pausedUntil: null,
    lastSentAt: null,
  },
  subscriptions: [],
  status: {
    state: "disabled",
    reason: null,
    nextSendAt: null,
    eligible: 4,
    servedToday: 0,
    todayReviews: 0,
    neverReviewed: 4,
  },
};

const enabled: NotificationState = {
  ...disabled,
  settings: { ...disabled.settings, enabled: true },
  subscriptions: [{
    id: "sub-1",
    endpoint: "https://push.example/one",
    label: "Android Chrome",
    userAgent: "test",
    enabled: true,
    createdAt: "2026-10-20T03:00:00.000Z",
    lastSuccessAt: null,
    failureCount: 0,
  }],
  status: { ...disabled.status, state: "active", nextSendAt: "2026-10-20T03:05:00.000Z" },
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderPanel(state: NotificationState) {
  vi.mocked(getNotificationState).mockResolvedValue(state);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={queryClient}><ReviewCardsPanel /></QueryClientProvider>);
  return queryClient;
}

describe("review cards panel", () => {
  test("subscribes the browser before enabling the master switch", async () => {
    vi.mocked(updateNotificationSettings).mockResolvedValue(enabled);
    const user = userEvent.setup();
    renderPanel(disabled);

    await user.click(await screen.findByRole("button", { name: /Enable on this device/ }));

    await waitFor(() => expect(subscribeCurrentDevice).toHaveBeenCalledWith("vapid-public-key"));
    await waitFor(() => expect(updateNotificationSettings).toHaveBeenCalledWith({ enabled: true }));
    expect(await screen.findByRole("button", { name: /Turn off/ })).toBeInTheDocument();
  });

  test("shows the active schedule and sends a test card", async () => {
    const user = userEvent.setup();
    renderPanel(enabled);

    expect(await screen.findByText(/The next card is due around/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Send test card/ }));
    await waitFor(() => expect(sendTestNotification).toHaveBeenCalled());
  });

  test("disables cards without unregistering the device", async () => {
    vi.mocked(updateNotificationSettings).mockResolvedValue(disabled);
    const user = userEvent.setup();
    renderPanel(enabled);

    await user.click(await screen.findByRole("button", { name: /Turn off/ }));

    await waitFor(() => expect(updateNotificationSettings).toHaveBeenCalledWith({ enabled: false }));
    expect(await screen.findByRole("button", { name: /Enable on this device/ })).toBeInTheDocument();
    expect(currentPushSubscription).toHaveBeenCalled();
  });

  test("repairs a device subscription after a VAPID key change", async () => {
    vi.mocked(repairRotatedSubscription).mockResolvedValue(true);
    renderPanel(enabled);

    await waitFor(() => expect(repairRotatedSubscription).toHaveBeenCalledWith("vapid-public-key"));
  });

  test("saves custom quiet hours in WIB minutes", async () => {
    vi.mocked(updateNotificationSettings).mockResolvedValue(enabled);
    const user = userEvent.setup();
    renderPanel(enabled);

    await user.click(await screen.findByText("Timing and privacy"));
    const start = await screen.findByLabelText("From");
    const end = screen.getByLabelText("Until");
    await user.clear(start);
    await user.type(start, "22:30");
    await user.clear(end);
    await user.type(end, "05:45");
    await user.click(screen.getByRole("button", { name: "Save quiet hours" }));

    await waitFor(() => expect(updateNotificationSettings).toHaveBeenCalledWith({
      quietHours: { start: 22 * 60 + 30, end: 5 * 60 + 45 },
    }));
  });
});
