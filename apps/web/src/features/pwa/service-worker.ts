import { toast } from "sonner";

const UPDATE_CHECK_INTERVAL = 60_000;

/**
 * Watches an active service-worker registration. A foreground check asks the
 * browser for a new worker when the app becomes visible or focused, so an
 * installed PWA does not wait for the next full navigation.
 */
export function watchForServiceWorkerUpdates(registration: ServiceWorkerRegistration) {
  const workers = new Map<ServiceWorker, () => void>();

  const onUpdateFound = () => {
    const worker = registration.installing;
    if (!worker) return;
    const onStateChange = () => {
      if (worker.state === "installed" && navigator.serviceWorker.controller) {
        toast.info("A new Wordkeep version is ready.", {
          action: { label: "Reload", onClick: () => window.location.reload() },
        });
      }
    };
    workers.set(worker, onStateChange);
    worker.addEventListener("statechange", onStateChange);
  };
  registration.addEventListener("updatefound", onUpdateFound);

  let lastCheck = 0;
  const checkForUpdate = () => {
    if (document.visibilityState !== "visible") return;
    const now = Date.now();
    if (now - lastCheck < UPDATE_CHECK_INTERVAL) return;
    lastCheck = now;
    void registration.update().catch(() => undefined);
  };
  document.addEventListener("visibilitychange", checkForUpdate);
  window.addEventListener("focus", checkForUpdate);

  return () => {
    registration.removeEventListener("updatefound", onUpdateFound);
    for (const [worker, onStateChange] of workers) worker.removeEventListener("statechange", onStateChange);
    document.removeEventListener("visibilitychange", checkForUpdate);
    window.removeEventListener("focus", checkForUpdate);
  };
}
