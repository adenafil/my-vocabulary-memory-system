import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

type CaptureSelectionModeValue = {
  active: boolean;
  setActive: (active: boolean) => void;
};

const CaptureSelectionModeContext = createContext<CaptureSelectionModeValue | null>(null);

/**
 * Lets a page tell the shell that its capture grid is selecting. The mobile
 * workspace pill steps aside so the selection bar can use the same thumb slot
 * instead of stacking two fixed bars at the bottom of a phone screen.
 */
export function CaptureSelectionModeProvider({ children }: { children: ReactNode }) {
  const [active, setActive] = useState(false);
  return <CaptureSelectionModeContext value={{ active, setActive }}>{children}</CaptureSelectionModeContext>;
}

export function useCaptureSelectionMode() {
  const value = useContext(CaptureSelectionModeContext);
  if (!value) throw new Error("useCaptureSelectionMode must be used inside CaptureSelectionModeProvider.");
  return value;
}

/**
 * Optional on purpose: a page can be rendered on its own in tests. Without the
 * provider the page still selects captures, it simply has no shell nav to hide.
 */
export function useCaptureSelectionChrome(active: boolean) {
  const setActive = useContext(CaptureSelectionModeContext)?.setActive;
  useEffect(() => {
    if (!setActive) return;
    setActive(active);
    return () => setActive(false);
  }, [active, setActive]);
}
