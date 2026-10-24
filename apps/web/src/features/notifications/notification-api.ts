import { api } from "@/lib/api-client";
import type { NotificationSettingsInput, NotificationState, NotificationSubscription } from "@/types/api";

export function getNotificationState() {
  return api<NotificationState>("/api/v1/me/notifications");
}

export function updateNotificationSettings(input: NotificationSettingsInput) {
  return api<NotificationState>("/api/v1/me/notifications", {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function sendTestNotification() {
  return api<{ sent: number; failed: number }>("/api/v1/me/notifications/test", { method: "POST" });
}

export function pauseNotifications(until: string | null) {
  return api<NotificationState>("/api/v1/me/notifications/pause", {
    method: "POST",
    body: JSON.stringify({ until }),
  });
}

export function registerPushSubscription(input: {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  label?: string;
}) {
  return api<{ subscription: NotificationSubscription }>("/api/v1/me/notifications/subscriptions", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function removePushSubscription(endpoint: string) {
  return api<void>("/api/v1/me/notifications/subscriptions", {
    method: "DELETE",
    body: JSON.stringify({ endpoint }),
  });
}
