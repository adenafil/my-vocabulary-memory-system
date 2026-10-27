import { afterEach, beforeEach, expect, test, vi } from "vitest";

const { toastInfo } = vi.hoisted(() => ({ toastInfo: vi.fn() }));
vi.mock("sonner", () => ({ toast: { info: toastInfo } }));

import { watchForServiceWorkerUpdates } from "./service-worker";

class FakeWorker extends EventTarget {
  state: ServiceWorkerState = "installing";
}

function createRegistration() {
  const listeners = new Map<string, () => void>();
  return {
    installing: null as ServiceWorker | null,
    addEventListener: vi.fn((type: string, listener: () => void) => {
      listeners.set(type, listener);
    }),
    removeEventListener: vi.fn((type: string, listener: () => void) => {
      if (listeners.get(type) === listener) listeners.delete(type);
    }),
    update: vi.fn().mockResolvedValue(undefined),
    listeners,
  };
}

beforeEach(() => {
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
});

afterEach(() => {
  Reflect.deleteProperty(navigator, "serviceWorker");
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
  vi.clearAllMocks();
});

test("checks for updates when the app returns to the foreground", () => {
  const registration = createRegistration();
  const stop = watchForServiceWorkerUpdates(registration as unknown as ServiceWorkerRegistration);

  window.dispatchEvent(new Event("focus"));
  expect(registration.update).toHaveBeenCalledTimes(1);

  // The second foreground signal in the same minute is throttled.
  document.dispatchEvent(new Event("visibilitychange"));
  expect(registration.update).toHaveBeenCalledTimes(1);

  stop();
  window.dispatchEvent(new Event("focus"));
  expect(registration.update).toHaveBeenCalledTimes(1);
});

test("does not check while the app is hidden", () => {
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
  const registration = createRegistration();
  const stop = watchForServiceWorkerUpdates(registration as unknown as ServiceWorkerRegistration);

  window.dispatchEvent(new Event("focus"));

  expect(registration.update).not.toHaveBeenCalled();
  stop();
});

test("announces a new version when the updated worker installs", () => {
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: { controller: {} } });
  const registration = createRegistration();
  const stop = watchForServiceWorkerUpdates(registration as unknown as ServiceWorkerRegistration);

  const worker = new FakeWorker();
  registration.installing = worker as unknown as ServiceWorker;
  registration.listeners.get("updatefound")?.();
  worker.state = "installed";
  worker.dispatchEvent(new Event("statechange"));

  expect(toastInfo).toHaveBeenCalledWith(
    "A new Wordkeep version is ready.",
    expect.objectContaining({ action: expect.objectContaining({ label: "Reload" }) }),
  );
  stop();
});
