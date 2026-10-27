import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

const INSTALL_BANNER_SEEN_KEY = "wordkeep-install-banner-seen";

export type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: string }>;
};

type InstallPromptContextValue = {
  prompt: InstallPromptEvent | null;
  bannerOpen: boolean;
  install: () => Promise<void>;
  dismissBanner: () => void;
};

const InstallPromptContext = createContext<InstallPromptContextValue | null>(null);

function readSeen(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(INSTALL_BANNER_SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

/** One-time nudge: the header install button stays available after this. */
export function markInstallBannerSeen() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(INSTALL_BANNER_SEEN_KEY, "1");
  } catch {
    // Private browsing can reject writes; the in-memory state still works.
  }
}

function isStandalone() {
  if (typeof window === "undefined") return false;
  const display = typeof window.matchMedia === "function" && window.matchMedia("(display-mode: standalone)").matches;
  const ios = (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return display || ios;
}

/**
 * Captures the browser's install event once, at the app root, so an event
 * fired before the shell mounts is not lost. The header button and one-time
 * banner both read this state.
 */
export function InstallPromptProvider({ children }: { children: ReactNode }) {
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);
  const [bannerOpen, setBannerOpen] = useState(false);
  const shown = useRef(false);

  useEffect(() => {
    const onPrompt = (event: Event) => {
      const installEvent = event as InstallPromptEvent;
      installEvent.preventDefault();
      if (isStandalone()) return;
      setPrompt(installEvent);
      if (!shown.current && !readSeen()) {
        shown.current = true;
        setBannerOpen(true);
      }
    };
    const onInstalled = () => {
      setPrompt(null);
      setBannerOpen(false);
      shown.current = true;
      markInstallBannerSeen();
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const install = useCallback(async () => {
    if (!prompt) return;
    const event = prompt;
    // beforeinstallprompt is single-use: hide the affordances as soon as the
    // browser sheet is requested, even if the owner dismisses it.
    setPrompt(null);
    setBannerOpen(false);
    shown.current = true;
    markInstallBannerSeen();
    try {
      await event.prompt();
      await event.userChoice;
    } catch {
      // The browser can reject prompt() if it was already used or is not allowed.
    }
  }, [prompt]);

  const dismissBanner = useCallback(() => {
    setBannerOpen(false);
    shown.current = true;
    markInstallBannerSeen();
  }, []);

  const value = useMemo<InstallPromptContextValue>(() => ({
    prompt,
    bannerOpen,
    install,
    dismissBanner,
  }), [prompt, bannerOpen, install, dismissBanner]);

  return <InstallPromptContext value={value}>{children}</InstallPromptContext>;
}

export function useInstallPrompt() {
  const context = use(InstallPromptContext);
  if (!context) throw new Error("useInstallPrompt must be used inside InstallPromptProvider.");
  return context;
}
