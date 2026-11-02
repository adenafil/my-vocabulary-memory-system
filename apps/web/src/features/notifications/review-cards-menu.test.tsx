import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { NotificationState } from "@/types/api";
import {
  getNotificationState,
  sendTestNotification,
  updateNotificationSettings,
} from "./notification-api";
import {
  currentPushSubscription,
  getPushAvailability,
  repairRotatedSubscription,
  subscribeCurrentDevice,
  unsubscribeCurrentDevice,
} from "./push-client";
import { ReviewCardsMenu } from "./review-cards-menu";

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
  unsubscribeCurrentDevice: vi.fn(async () => undefined),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

/** Radix measures its popper content with ResizeObserver, which jsdom lacks. */
class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const deviceSubscription = { endpoint: "https://push.example/one" } as PushSubscription;

const disabled: NotificationState = {
  supported: true,
  vapidPublicKey: "vapid-public-key",
  settings: {
    enabled: false,
    intervalMinutes: 5,
    reviewIntervalDays: 7,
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

const deviceOff: NotificationState = {
  ...enabled,
  subscriptions: [],
  status: { ...enabled.status, state: "no_device", nextSendAt: null },
};

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", MockResizeObserver);
  vi.mocked(currentPushSubscription).mockResolvedValue(deviceSubscription);
  vi.mocked(getPushAvailability).mockReturnValue("supported");
  vi.mocked(repairRotatedSubscription).mockResolvedValue(false);
  vi.mocked(subscribeCurrentDevice).mockResolvedValue({ endpoint: "https://push.example/one", permission: "granted" });
  vi.mocked(unsubscribeCurrentDevice).mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

function renderMenu(state: NotificationState) {
  vi.mocked(getNotificationState).mockResolvedValue(state);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={queryClient}><ReviewCardsMenu /></QueryClientProvider>);
  return queryClient;
}

async function openMenu(user: ReturnType<typeof userEvent.setup>, state: NotificationState) {
  renderMenu(state);
  const trigger = await screen.findByRole("button", { name: /Review cards:/ });
  await user.click(trigger);
  return trigger;
}

describe("review cards menu", () => {
  test("subscribes the browser before enabling review cards", async () => {
    vi.mocked(updateNotificationSettings).mockResolvedValue(enabled);
    const user = userEvent.setup();
    await openMenu(user, disabled);

    const deviceSwitch = await screen.findByRole("switch", { name: "This device" });
    await waitFor(() => expect(deviceSwitch).toBeEnabled());
    await user.click(deviceSwitch);

    await waitFor(() => expect(subscribeCurrentDevice).toHaveBeenCalledWith("vapid-public-key"));
    await waitFor(() => expect(updateNotificationSettings).toHaveBeenCalledWith({ enabled: true }));
    expect(await screen.findByRole("button", { name: "Review cards: On" })).toBeInTheDocument();
  });

  test("shows the active schedule and sends a test card", async () => {
    const user = userEvent.setup();
    await openMenu(user, enabled);

    expect(await screen.findByText(/The next card is due around/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Send test card/ }));
    await waitFor(() => expect(sendTestNotification).toHaveBeenCalled());
  });

  test("turns off only this device without changing the account switch", async () => {
    const user = userEvent.setup();
    await openMenu(user, enabled);

    const deviceSwitch = await screen.findByRole("switch", { name: "This device" });
    await waitFor(() => expect(deviceSwitch).toBeChecked());
    vi.mocked(getNotificationState).mockResolvedValue(deviceOff);
    await user.click(deviceSwitch);

    await waitFor(() => expect(unsubscribeCurrentDevice).toHaveBeenCalled());
    expect(updateNotificationSettings).not.toHaveBeenCalled();
    expect(await screen.findByRole("button", { name: "Review cards: This device off" })).toBeInTheDocument();
  });

  test("repairs a device subscription after a VAPID key change", async () => {
    vi.mocked(repairRotatedSubscription).mockResolvedValue(true);
    renderMenu(enabled);

    await waitFor(() => expect(repairRotatedSubscription).toHaveBeenCalledWith("vapid-public-key"));
  });

  test("saves custom quiet hours in WIB minutes", async () => {
    vi.mocked(updateNotificationSettings).mockResolvedValue(enabled);
    const user = userEvent.setup();
    await openMenu(user, enabled);

    await user.click(await screen.findByRole("button", { name: /Setup/ }));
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

  test("can turn every device off from setup", async () => {
    vi.mocked(updateNotificationSettings).mockResolvedValue(disabled);
    const user = userEvent.setup();
    await openMenu(user, enabled);

    await user.click(await screen.findByRole("button", { name: /Setup/ }));
    await user.click(await screen.findByRole("button", { name: /Turn off everywhere/ }));

    await waitFor(() => expect(updateNotificationSettings).toHaveBeenCalledWith({ enabled: false }));
  });

  test("keeps the setup heading and close control pinned above the scrolling body", async () => {
    const user = userEvent.setup();
    await openMenu(user, enabled);

    await user.click(await screen.findByRole("button", { name: /Setup/ }));
    const dialog = await screen.findByRole("dialog", { name: "Review card setup" });
    const scrollArea = screen.getByTestId("review-cards-setup-scroll");

    expect(dialog).toHaveClass("flex-col", "overflow-hidden");
    expect(dialog).toContainElement(scrollArea);
    expect(scrollArea).toHaveClass("overflow-y-auto", "min-h-0");
    expect(scrollArea).toContainElement(screen.getByText("Minutes between cards"));
    expect(scrollArea).not.toContainElement(screen.getByRole("heading", { name: "Review card setup" }));
    expect(scrollArea).not.toContainElement(screen.getByRole("button", { name: "Close" }));
  });

  test("stays hidden when the server cannot send push cards", async () => {
    renderMenu({ ...disabled, supported: false });

    await waitFor(() => expect(getNotificationState).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: /Review cards:/ })).not.toBeInTheDocument();
  });
});
