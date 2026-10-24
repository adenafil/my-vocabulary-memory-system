import { registerPushSubscription, removePushSubscription } from "./notification-api";

export type PushAvailability = "supported" | "insecure" | "unsupported";

/** Web Push needs a secure context, the Notification API, a worker, and PushManager. */
export function getPushAvailability(): PushAvailability {
  if (typeof window === "undefined") return "unsupported";
  if (!window.isSecureContext) return "insecure";
  if (
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    !("Notification" in window)
  ) {
    return "unsupported";
  }
  return "supported";
}

/** VAPID keys travel as unpadded base64url; subscribe() wants raw bytes. */
export function urlBase64ToUint8Array(value: string): Uint8Array<ArrayBuffer> {
  const normalized = value.trim().replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function deviceLabel(): string {
  const agent = navigator.userAgent;
  const platform = /Android/i.test(agent)
    ? "Android"
    : /iPhone|iPad|iPod/i.test(agent)
      ? "iOS"
      : /Macintosh|Mac OS X/i.test(agent)
        ? "Mac"
        : /Windows/i.test(agent)
          ? "Windows"
          : /Linux/i.test(agent)
            ? "Linux"
            : "this browser";
  const browser = /Edg\//i.test(agent)
    ? "Edge"
    : /Firefox\//i.test(agent)
      ? "Firefox"
      : /Chrome\/|CriOS\//i.test(agent)
        ? "Chrome"
        : /Safari\//i.test(agent)
          ? "Safari"
          : "Browser";
  return `${browser} on ${platform}`.slice(0, 80);
}

async function activeRegistration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration();
  if (existing?.active) return existing;
  await navigator.serviceWorker.register("/sw.js");
  return navigator.serviceWorker.ready;
}

function matchesKey(existing: ArrayBuffer | null, expected: Uint8Array<ArrayBuffer>): boolean {
  if (!existing) return false;
  const bytes = new Uint8Array(existing);
  if (bytes.length !== expected.length) return false;
  return bytes.every((value, index) => value === expected[index]);
}

export type SubscribeDeviceResult = {
  endpoint: string;
  permission: NotificationPermission;
};

/**
 * Registers this browser profile for push. Runs the permission prompt only
 * from a direct user gesture (the enable button); `repair` calls it silently
 * when permission has already been granted.
 */
export async function subscribeCurrentDevice(vapidPublicKey: string): Promise<SubscribeDeviceResult> {
  const availability = getPushAvailability();
  if (availability === "insecure") {
    throw new Error("Review cards need HTTPS (or localhost) so the browser can reach the push service.");
  }
  if (availability === "unsupported") {
    throw new Error("This browser cannot receive review cards. On iPhone, add Wordkeep to the Home Screen first.");
  }

  const permission = Notification.permission === "default"
    ? await Notification.requestPermission()
    : Notification.permission;
  if (permission !== "granted") {
    throw new Error("Notifications are blocked for Wordkeep. Allow them in your browser settings, then try again.");
  }

  const registration = await activeRegistration();
  const applicationServerKey = urlBase64ToUint8Array(vapidPublicKey);
  let subscription = await registration.pushManager.getSubscription();
  // A changed VAPID key makes the old endpoint unusable. Replace it instead of
  // registering a subscription the push service will reject.
  if (subscription && !matchesKey(subscription.options.applicationServerKey, applicationServerKey)) {
    await subscription.unsubscribe().catch(() => undefined);
    subscription = null;
  }
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey,
    });
  }

  const json = subscription.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) {
    throw new Error("The browser returned an incomplete push subscription.");
  }
  await registerPushSubscription({
    endpoint: json.endpoint,
    keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
    label: deviceLabel(),
  });
  return { endpoint: json.endpoint, permission };
}

export async function currentPushSubscription(): Promise<PushSubscription | null> {
  if (!("serviceWorker" in navigator)) return null;
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration || !registration.pushManager) return null;
  return registration.pushManager.getSubscription();
}

/**
 * Repairs a local subscription left behind by a VAPID key change. Never prompts
 * and never registers a device that had not opted in, so opening the panel on a
 * second device cannot silently subscribe it.
 */
export async function repairRotatedSubscription(vapidPublicKey: string): Promise<boolean> {
  if (getPushAvailability() !== "supported" || Notification.permission !== "granted") return false;
  const existing = await currentPushSubscription();
  if (!existing) return false;
  if (matchesKey(existing.options.applicationServerKey, urlBase64ToUint8Array(vapidPublicKey))) return false;
  await subscribeCurrentDevice(vapidPublicKey);
  return true;
}

/**
 * Removes this browser profile both server-side and locally. Must run before
 * the session cookie is cleared, because the delete endpoint is owner-scoped.
 */
export async function unsubscribeCurrentDevice(): Promise<void> {
  const subscription = await currentPushSubscription();
  if (!subscription) return;
  try {
    await removePushSubscription(subscription.endpoint);
  } finally {
    await subscription.unsubscribe().catch(() => undefined);
  }
}
