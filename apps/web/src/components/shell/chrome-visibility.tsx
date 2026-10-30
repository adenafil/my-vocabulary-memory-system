import { createContext, use, type ReactNode } from "react";
import { useAutoHideChrome } from "./use-auto-hide-chrome";

const ChromeVisibilityContext = createContext<boolean | null>(null);

/**
 * Owns the one scroll subscription that decides whether the shell chrome is
 * tucked away. Pages that need to collapse their own chrome read the same
 * value instead of attaching a second listener, so the header, bottom bar, and
 * route-level chrome always move on the same frame.
 */
export function ChromeVisibilityProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const hidden = useAutoHideChrome(enabled);
  return <ChromeVisibilityContext value={hidden}>{children}</ChromeVisibilityContext>;
}

export function useChromeHidden() {
  const hidden = use(ChromeVisibilityContext);
  if (hidden === null) throw new Error("useChromeHidden must be used inside ChromeVisibilityProvider.");
  return hidden;
}
