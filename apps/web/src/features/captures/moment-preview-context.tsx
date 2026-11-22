import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { preloadCaptureImage } from "./capture-prefetch";
import { shouldWarmYouTubePlayback } from "./youtube-iframe-api";
import type { YouTubeMoment } from "./youtube-moment";
import { YouTubeMomentPlayer } from "./youtube-moment-player";

/** Everything the shared preview needs to draw one card's moment. */
export type MomentPreviewTarget = {
  captureId: string;
  moment: YouTubeMoment;
  posterUrl?: string | null | undefined;
  posterFit?: "contain" | "cover" | undefined;
  title?: string | null | undefined;
  channel?: string | null | undefined;
  /** The card's media box. The overlay is positioned over this element. */
  anchor: HTMLElement;
};

type MomentPreviewStore = {
  activeId: string | null;
  soundOn: boolean;
  register: (target: MomentPreviewTarget) => void;
  unregister: (captureId: string) => void;
  warm: (target: MomentPreviewTarget) => void;
  activate: (target: MomentPreviewTarget) => void;
  deactivate: (captureId: string) => void;
  setSoundOn: (soundOn: boolean) => void;
};

type PreviewSlot = {
  videoId: string;
  moment: YouTubeMoment;
  target: MomentPreviewTarget;
  posterUrl?: string | null | undefined;
  posterFit: "contain" | "cover";
  title?: string | null | undefined;
  channel?: string | null | undefined;
  lastUsedAt: number;
};

const MomentPreviewContext = createContext<MomentPreviewStore | null>(null);

/**
 * Two players is enough to cover a session that mixes videos without turning a
 * phone into a wall of hidden iframes. Same-video cues reuse one player and
 * only seek, so a typical subtitle session never needs the second slot.
 */
const MAX_PREVIEW_PLAYERS = 2;
const HIDDEN_PLAYER_STYLE = { top: 0, left: -10_000, width: 320, height: 200, visibility: "hidden" as const };
const ACTIVE_PLAYER_STYLE = { top: 0, left: 0, width: 0, height: 0 };
/** Let the card's hover lift and any filter reflow settle under the overlay. */
const POSITION_TRACKING_MS = 700;

function sameMoment(a: YouTubeMoment, b: YouTubeMoment): boolean {
  return a.videoId === b.videoId && a.startMs === b.startMs && a.endMs === b.endMs && a.playableInEmbed === b.playableInEmbed;
}

function slotFromTarget(target: MomentPreviewTarget, lastUsedAt = Date.now()): PreviewSlot {
  return {
    videoId: target.moment.videoId,
    moment: target.moment,
    target,
    posterUrl: target.posterUrl,
    posterFit: target.posterFit ?? "contain",
    title: target.title,
    channel: target.channel,
    lastUsedAt,
  };
}

function slotWithTarget(slot: PreviewSlot, target: MomentPreviewTarget): PreviewSlot {
  return {
    ...slot,
    videoId: target.moment.videoId,
    moment: target.moment,
    target,
    posterUrl: target.posterUrl,
    posterFit: target.posterFit ?? slot.posterFit,
    title: target.title,
    channel: target.channel,
    lastUsedAt: Date.now(),
  };
}

/**
 * Owns the single visible moment preview and a small pool of warm players for
 * the Session and Inbox grids.
 *
 * A tile registers the media box it wants covered. Warming on page load gives
 * the first videos a head start; moving between cards changes the active target
 * and lets the player seek instead of rebuilding an iframe. Only one overlay is
 * visible at a time, but a warm player for the previous video can stay paused
 * and hidden so returning to it is instant.
 */
export function MomentPreviewProvider({ children }: { children: ReactNode }) {
  const [registry, setRegistry] = useState<ReadonlyMap<string, MomentPreviewTarget>>(() => new Map());
  const [slots, setSlots] = useState<PreviewSlot[]>([]);
  const [activeTarget, setActiveTarget] = useState<MomentPreviewTarget | null>(null);
  const [soundOn, setSoundOnState] = useState(true);

  const activeTargetRef = useRef(activeTarget);
  activeTargetRef.current = activeTarget;
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const layerRef = useRef<HTMLDivElement | null>(null);
  const warmedRef = useRef(false);
  /** A mute belongs to the card, not to the shared player that happens to be next. */
  const soundByCaptureRef = useRef(new Map<string, boolean>());

  const register = useCallback((target: MomentPreviewTarget) => {
    setRegistry(current => {
      const next = new Map(current);
      next.set(target.captureId, target);
      return next;
    });
    // A refetch can change the cue behind the card that is already open. Move
    // the player with it instead of waiting for another hover.
    setActiveTarget(current => current?.captureId === target.captureId ? target : current);
    setSlots(current => {
      const index = current.findIndex(slot => slot.target.captureId === target.captureId);
      if (index === -1) return current;
      const slot = current[index]!;
      if (slot.moment.videoId === target.moment.videoId && sameMoment(slot.moment, target.moment) && slot.posterUrl === target.posterUrl) return current;
      const next = current.slice();
      next[index] = slotWithTarget(slot, target);
      return next;
    });
  }, []);

  const unregister = useCallback((captureId: string) => {
    setRegistry(current => {
      if (!current.has(captureId)) return current;
      const next = new Map(current);
      next.delete(captureId);
      return next;
    });
    // The card may have been deleted, filtered away, or paginated out while it
    // owned the preview. Never leave an overlay pointing at a removed box, and
    // do not keep a warm iframe for a card that no longer exists.
    setActiveTarget(current => current?.captureId === captureId ? null : current);
    setSlots(current => {
      const next = current.filter(slot => slot.target.captureId !== captureId);
      return next.length === current.length ? current : next;
    });
    soundByCaptureRef.current.delete(captureId);
  }, []);

  /**
   * Hovering a card asks for its video early. This never evicts a player: a
   * pointer crossing a grid should not churn iframes. `activate` is allowed to
   * evict once the card actually settles. This is explicit reader intent, so it
   * runs even on a connection where page-load warming was skipped.
   */
  const warm = useCallback((target: MomentPreviewTarget) => {
    const active = activeTargetRef.current;
    setSlots(current => {
      const index = current.findIndex(slot => slot.videoId === target.moment.videoId);
      if (index === -1) {
        if (current.length >= MAX_PREVIEW_PLAYERS) return current;
        return [...current, slotFromTarget(target)];
      }
      // The visible player must not seek to a new cue before the hover delay
      // has elapsed. Warming an inactive slot can safely move its paused cue.
      if (active?.moment.videoId === target.moment.videoId) return current;
      const slot = current[index]!;
      if (sameMoment(slot.moment, target.moment)) return current;
      const next = current.slice();
      next[index] = slotWithTarget(slot, target);
      return next;
    });
  }, []);

  const activate = useCallback((target: MomentPreviewTarget) => {
    // Restore the card's own sound choice. A card the reader never muted asks
    // for sound again, matching the old per-tile preview behavior.
    setSoundOnState(soundByCaptureRef.current.get(target.captureId) ?? true);
    setActiveTarget(target);
    setSlots(current => {
      const index = current.findIndex(slot => slot.videoId === target.moment.videoId);
      if (index !== -1) {
        const next = current.slice();
        next[index] = slotWithTarget(next[index]!, target);
        return next;
      }

      const next = [...current, slotFromTarget(target)];
      if (next.length <= MAX_PREVIEW_PLAYERS) return next;

      // The active video always survives. Evict the coldest inactive slot.
      const evict = next
        .filter(slot => slot.videoId !== target.moment.videoId)
        .sort((a, b) => a.lastUsedAt - b.lastUsedAt)[0];
      return evict ? next.filter(slot => slot.videoId !== evict.videoId) : next;
    });
    if (target.posterUrl) void preloadCaptureImage(target.posterUrl);
  }, []);

  const deactivate = useCallback((captureId: string) => {
    setActiveTarget(current => current?.captureId === captureId ? null : current);
  }, []);

  /**
   * Page-load warm-up. The registry arrives one card at a time, so wait for the
   * first moment and then give the first two distinct videos a hidden player.
   * Save-Data and 2G connections skip this entirely.
   */
  useEffect(() => {
    if (warmedRef.current || !shouldWarmYouTubePlayback()) return;
    const candidates = Array.from(registry.values()).filter(target => target.moment.playableInEmbed);
    if (candidates.length === 0) return;

    warmedRef.current = true;
    const chosen: MomentPreviewTarget[] = [];
    const seen = new Set<string>();
    for (const target of candidates) {
      if (seen.has(target.moment.videoId)) continue;
      seen.add(target.moment.videoId);
      chosen.push(target);
      if (chosen.length >= MAX_PREVIEW_PLAYERS) break;
    }

    setSlots(current => {
      const next = current.slice();
      for (const target of chosen) {
        if (next.some(slot => slot.videoId === target.moment.videoId)) continue;
        next.push(slotFromTarget(target));
      }
      return next;
    });
    for (const target of chosen) {
      if (target.posterUrl) void preloadCaptureImage(target.posterUrl);
    }
  }, [registry]);

  const updateLayerPosition = useCallback(() => {
    const wrapper = wrapperRef.current;
    const layer = layerRef.current;
    const target = activeTargetRef.current;
    if (!wrapper || !layer || !target) return;
    if (!target.anchor.isConnected) {
      setActiveTarget(current => current?.captureId === target.captureId ? null : current);
      return;
    }

    const wrapperRect = wrapper.getBoundingClientRect();
    const anchorRect = target.anchor.getBoundingClientRect();
    layer.style.visibility = "visible";
    layer.style.top = `${anchorRect.top - wrapperRect.top}px`;
    layer.style.left = `${anchorRect.left - wrapperRect.left}px`;
    layer.style.width = `${anchorRect.width}px`;
    layer.style.height = `${anchorRect.height}px`;
  }, []);

  // The overlay is absolute inside the wrapper, so scrolling moves both boxes
  // together. Layout effects keep the first paint aligned; the short frame loop
  // follows the card's hover lift without re-rendering React on every frame.
  useLayoutEffect(() => {
    updateLayerPosition();
  }, [activeTarget, slots, updateLayerPosition]);

  useEffect(() => {
    if (!activeTarget) return;
    let frame = 0;
    const started = performance.now();
    const tick = () => {
      updateLayerPosition();
      if (performance.now() - started < POSITION_TRACKING_MS) {
        frame = window.requestAnimationFrame(tick);
      }
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [activeTarget, updateLayerPosition]);

  useEffect(() => {
    if (!activeTarget) return;
    const handleResize = () => updateLayerPosition();
    window.addEventListener("resize", handleResize);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(handleResize);
      observer.observe(activeTarget.anchor);
      if (wrapperRef.current) observer.observe(wrapperRef.current);
    }

    return () => {
      window.removeEventListener("resize", handleResize);
      observer?.disconnect();
    };
  }, [activeTarget, updateLayerPosition]);

  const setSoundOn = useCallback((next: boolean) => {
    const captureId = activeTargetRef.current?.captureId;
    if (captureId) soundByCaptureRef.current.set(captureId, next);
    setSoundOnState(next);
  }, []);

  const value = useMemo<MomentPreviewStore>(() => ({
    activeId: activeTarget?.captureId ?? null,
    soundOn,
    register,
    unregister,
    warm,
    activate,
    deactivate,
    setSoundOn,
  }), [activeTarget?.captureId, soundOn, register, unregister, warm, activate, deactivate, setSoundOn]);

  return <MomentPreviewContext.Provider value={value}>
    <div ref={wrapperRef} className="relative">
      {children}
      {slots.map(slot => {
        const isActive = activeTarget?.moment.videoId === slot.videoId;
        const moment = isActive ? activeTarget.moment : slot.moment;
        const posterUrl = isActive ? activeTarget.posterUrl : slot.posterUrl;
        return <div
          key={slot.videoId}
          ref={isActive ? layerRef : undefined}
          data-preview-slot={slot.videoId}
          data-preview-for={isActive ? activeTarget.captureId : undefined}
          role={isActive ? "group" : undefined}
          aria-label={isActive ? "Moment preview" : undefined}
          aria-hidden={isActive ? undefined : true}
          style={isActive ? ACTIVE_PLAYER_STYLE : HIDDEN_PLAYER_STYLE}
          className={cn(
            "pointer-events-none absolute z-30 overflow-hidden rounded-2xl border-2 border-ink bg-sticker-ink shadow-hard",
            !isActive && "z-0",
          )}
        >
          <YouTubeMomentPlayer
            preview
            autoActivate
            resumeOnActivate
            paused={!isActive}
            moment={moment}
            posterUrl={posterUrl}
            posterFit={isActive ? activeTarget.posterFit : slot.posterFit}
            title={isActive ? activeTarget.title : slot.title}
            channel={isActive ? activeTarget.channel : slot.channel}
            soundOn={soundOn}
            onSoundChange={setSoundOn}
          />
        </div>;
      })}
    </div>
  </MomentPreviewContext.Provider>;
}

/**
 * Hover-preview ownership for one card. Without a provider — a standalone tile
 * in a test, for example — the card falls back to its own local state.
 *
 * The callbacks are stable even as the shared store's active card and sound
 * change. Tiles register from an effect, so an unstable callback would make
 * registration and provider rendering chase each other forever.
 */
export function useMomentPreview(captureId: string) {
  const shared = useContext(MomentPreviewContext);
  const sharedRef = useRef(shared);
  sharedRef.current = shared;
  const [localActive, setLocalActive] = useState(false);
  const [localSoundOn, setLocalSoundOn] = useState(true);

  const register = useCallback((target: MomentPreviewTarget) => {
    sharedRef.current?.register(target);
  }, []);

  const unregister = useCallback(() => {
    sharedRef.current?.unregister(captureId);
  }, [captureId]);

  const warm = useCallback((target: MomentPreviewTarget) => {
    sharedRef.current?.warm(target);
  }, []);

  const activate = useCallback((target: MomentPreviewTarget) => {
    const store = sharedRef.current;
    if (store) {
      store.activate(target);
      return;
    }
    setLocalActive(true);
    setLocalSoundOn(true);
  }, []);

  const deactivate = useCallback(() => {
    const store = sharedRef.current;
    if (store) {
      store.deactivate(captureId);
      return;
    }
    setLocalActive(false);
  }, [captureId]);

  const setSoundOn = useCallback((next: boolean) => {
    const store = sharedRef.current;
    if (store) {
      store.setSoundOn(next);
      return;
    }
    setLocalSoundOn(next);
  }, []);

  // A card can leave the grid while it owns the preview (pagination, search,
  // deletion). Clear its claim so the next hover is never blocked by a ghost,
  // and drop its warm player so a removed card cannot keep an iframe alive.
  const deactivateRef = useRef(deactivate);
  deactivateRef.current = deactivate;
  useEffect(() => () => deactivateRef.current(), []);
  useEffect(() => {
    const id = captureId;
    return () => sharedRef.current?.unregister(id);
  }, [captureId]);

  return useMemo(() => ({
    active: shared ? shared.activeId === captureId : localActive,
    shared: shared !== null,
    soundOn: shared ? shared.soundOn : localSoundOn,
    register,
    unregister,
    warm,
    activate,
    deactivate,
    setSoundOn,
  }), [shared, captureId, localActive, localSoundOn, register, unregister, warm, activate, deactivate, setSoundOn]);
}
