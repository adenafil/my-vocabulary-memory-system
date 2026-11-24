import { useEffect, useRef, useState } from "react";
import { useTheme } from "@/features/theme/theme-provider";
import type { ThemeMode } from "@/features/theme/skins";
import { useMediaQuery } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";
import type { LiquidChromeProps } from "./liquid-chrome";
import { WordsparkMark } from "./wordspark";

export type AlbumChromeVariant = "stage" | "ground" | "sleeve" | "empty" | "tile";

type AlbumChromeCoverProps = {
  variant: AlbumChromeVariant;
  className?: string;
  /** Keep the flat pressing instead of mounting a canvas (used when the list is empty or the tile is a preview). */
  paused?: boolean;
  /** Render outside the active Album skin; used by the Appearance preview. */
  force?: boolean;
  /** Pin the palette to the previewed register; used by the Appearance preview. */
  modeOverride?: ThemeMode;
};

/** The Album-only shader preset. Slow, desaturated, and shallow so it reads as printed foil. */
function chromePreset(variant: AlbumChromeVariant, mode: ThemeMode): LiquidChromeProps {
  const ink = mode === "light";
  return {
    // Light Album prints the same pressing as ink on paper; the dark register
    // keeps the silver foil. The cool tint becomes a warm black after inversion.
    color: ink ? "#eef4ff" : "#fffdf5",
    lightMode: false,
    ink,
    inkContrast: 1.35,
    frequencyX: variant === "stage" ? 4.0 : 4.4,
    frequencyY: variant === "stage" ? 4.2 : 4.6,
    amplitude: variant === "stage" ? 0.38 : 0.34,
    detail: variant === "ground" ? 4 : 5,
    thickness: 1.2,
    depth: 1,
    roughness: 0.18,
    exposure: 1,
    interactive: variant === "stage",
    rippleStrength: 1,
    rippleSize: 1,
    tilt: variant === "stage" ? 0.8 : 0.45,
    intro: variant === "stage" || variant === "empty",
    maxDevicePixelRatio: variant === "stage" ? 1.5 : variant === "ground" ? 1 : 1.25,
    speed: variant === "ground" ? 0.075 : variant === "stage" ? 0.12 : 0.1,
    active: true,
    maxFps: variant === "stage" ? 60 : variant === "ground" ? 24 : 30,
  };
}

/** The flat, no-WebGL pressing. It keeps the cover looking intentional when motion is off. */
function ChromePoster() {
  const grooves = Array.from({ length: 17 }, (_, index) => 16 + index * 5);
  return (
    <div className="album-chrome__poster" data-testid="album-chrome-poster" aria-hidden="true">
      <svg viewBox="0 0 200 200" preserveAspectRatio="xMidYMid slice">
        <rect width="200" height="200" fill="var(--album-chrome-paper)" />
        <g fill="none" stroke="var(--album-chrome-groove)" strokeWidth="0.7">
          {grooves.map(radius => <circle key={radius} cx="100" cy="100" r={radius} />)}
        </g>
        <circle cx="100" cy="100" r="32" fill="var(--sticker-yellow)" stroke="var(--sticker-ink)" strokeWidth="2" />
        <circle cx="100" cy="100" r="2.4" fill="var(--sticker-ink)" />
      </svg>
      <WordsparkMark className="album-chrome__poster-mark" />
    </div>
  );
}

/** The pressing's centre label. On a live cover it anchors the record and gives
 * the eye a resting point even when the foil is mostly flat. */
function ChromeLabel({ small = false }: { small?: boolean }) {
  return (
    <span className={cn("album-chrome__label", small && "album-chrome__label--sm")} aria-hidden="true">
      <WordsparkMark className="album-chrome__label-mark" />
    </span>
  );
}

type LiveChromeModule = typeof import("./liquid-chrome");

/**
 * Loads the shader only when a cover is actually live. The flat poster holds
 * the frame while the chunk arrives, and a failed load stays a poster instead
 * of taking the page down with it.
 */
function LiveChrome(props: LiquidChromeProps) {
  const [Chrome, setChrome] = useState<LiveChromeModule["LiquidChrome"] | null>(null);
  const unavailableRef = useRef(props.onUnavailable);
  unavailableRef.current = props.onUnavailable;

  useEffect(() => {
    let cancelled = false;
    void import("./liquid-chrome")
      .then(module => {
        if (!cancelled) setChrome(() => module.LiquidChrome);
      })
      .catch(() => {
        if (!cancelled) unavailableRef.current?.();
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!Chrome) return <ChromePoster />;
  return <Chrome {...props} />;
}

/**
 * The living pressing: Album's one sanctioned piece of animated cover art.
 *
 * It is always an object — a framed sleeve, a first-pressing empty state, a
 * still preview, or the full-bleed cover stage behind the login card. It never
 * becomes a UI surface or a page-wide ground behind text.
 */
export function AlbumChromeCover({ variant, className, paused = false, force = false, modeOverride }: AlbumChromeCoverProps) {
  const { skin, mode: activeMode } = useTheme();
  const mode = modeOverride ?? activeMode;
  const reduceMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [saveData, setSaveData] = useState(false);
  const [webglUnavailable, setWebglUnavailable] = useState(false);

  useEffect(() => {
    if (typeof navigator === "undefined") return;
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    setSaveData(Boolean(connection?.saveData));
  }, []);

  if (!force && skin !== "album") return null;

  const live = !reduceMotion && !saveData && !paused && !webglUnavailable && variant !== "tile";
  return (
    <div
      data-skin="album"
      data-album-chrome={variant}
      data-album-register={mode === "light" ? "ink" : "chrome"}
      className={cn("album-chrome", `album-chrome--${variant}`, mode === "dark" ? "dark" : "album-chrome--ink", className)}
      aria-hidden="true"
    >
      <div className="album-chrome__print">
        {live ? <LiveChrome {...chromePreset(variant, mode)} onUnavailable={() => setWebglUnavailable(true)} /> : <ChromePoster />}
      </div>
      <div className="album-chrome__grid" />
      {live && variant === "sleeve" && <ChromeLabel small />}
      {live && variant === "empty" && <ChromeLabel />}
      {variant === "sleeve" && <span className="album-chrome__sticker">Vol. 01</span>}
      {variant === "empty" && <span className="album-chrome__sticker">First pressing</span>}
      {variant === "tile" && <span className="album-chrome__tile-dot" />}
      {variant === "stage" && (
        <div className="album-chrome__catalog">
          <span className="album-chrome__catalog-dot" />
          Wordkeep · Private pressing · 33⅓ rpm
        </div>
      )}
    </div>
  );
}
