import { useSyncExternalStore } from "react";
import { Toaster as Sonner, type ToasterProps } from "sonner";

// Matches Tailwind's `md` breakpoint used for the bottom nav (`md:hidden`):
// below 768px the workspace nav is a fixed bottom bar, so bottom-anchored
// toasts collide with navigation and the capture save bar.
// Note: Sonner only applies `mobileOffset` at viewport widths up to 600px and
// uses `offset` above that, so both are set so 601-767px widths (still top
// anchored, still below the `md` nav breakpoint) also clear the 64-70px header.
const MOBILE_TOAST_MEDIA = "(max-width: 767px)";
const TOP_TOAST_OFFSET = "calc(76px + env(safe-area-inset-top))";

function subscribeToMobileToastLayout(onChange: () => void) {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  const query = window.matchMedia(MOBILE_TOAST_MEDIA);
  if (typeof query.addEventListener === "function") {
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }
  query.addListener(onChange);
  return () => query.removeListener(onChange);
}

function getMobileToastLayoutSnapshot() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia(MOBILE_TOAST_MEDIA).matches;
}

function getMobileToastServerSnapshot() {
  return false;
}

export function Toaster(props: ToasterProps) {
  const isMobile = useSyncExternalStore(subscribeToMobileToastLayout, getMobileToastLayoutSnapshot, getMobileToastServerSnapshot);
  return <Sonner position={isMobile ? "top-center" : "bottom-right"} offset={{ top: TOP_TOAST_OFFSET }} mobileOffset={{ top: TOP_TOAST_OFFSET }} toastOptions={{ classNames: { toast: "!rounded-[var(--radius-control)] !border-[length:var(--line-width)] !border-border !bg-card !text-foreground !shadow-hard", title: "!font-heading !font-bold", description: "!text-muted-foreground" } }} {...props} />;
}
