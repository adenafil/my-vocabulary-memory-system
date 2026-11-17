import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

type MomentPreviewStore = {
  activeId: string | null;
  activate: (captureId: string) => void;
  deactivate: (captureId: string) => void;
};

const MomentPreviewContext = createContext<MomentPreviewStore | null>(null);

/**
 * Lets the Inbox and Session grids keep exactly one hover preview mounted.
 * A YouTube iframe is heavy, so a second card taking over unmounts the first.
 */
export function MomentPreviewProvider({ children }: { children: ReactNode }) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const activate = useCallback((captureId: string) => setActiveId(captureId), []);
  const deactivate = useCallback((captureId: string) => {
    setActiveId(current => current === captureId ? null : current);
  }, []);
  const value = useMemo(() => ({ activeId, activate, deactivate }), [activeId, activate, deactivate]);

  return <MomentPreviewContext.Provider value={value}>{children}</MomentPreviewContext.Provider>;
}

/**
 * Hover-preview ownership for one card. Without a provider — a standalone tile
 * in a test, for example — the card falls back to its own local state.
 */
export function useMomentPreview(captureId: string) {
  const shared = useContext(MomentPreviewContext);
  const [localActive, setLocalActive] = useState(false);

  const activate = useCallback(() => {
    if (shared) shared.activate(captureId);
    else setLocalActive(true);
  }, [shared, captureId]);

  const deactivate = useCallback(() => {
    if (shared) shared.deactivate(captureId);
    else setLocalActive(false);
  }, [shared, captureId]);

  // A card can leave the grid while it owns the preview (pagination, search,
  // deletion). Clear its claim so the next hover is never blocked by a ghost.
  const deactivateRef = useRef(deactivate);
  deactivateRef.current = deactivate;
  useEffect(() => () => deactivateRef.current(), []);

  return { active: shared ? shared.activeId === captureId : localActive, activate, deactivate };
}
