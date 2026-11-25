import { createContext, use, useCallback, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { appleTouchIconPath, manifestPath } from "./pwa-assets";
import { ensureSkinFonts } from "./skin-fonts";
import { DEFAULT_SKIN, isThemeMode, resolveSkinId, SKINS, type SkinId, type ThemeMode } from "./skins";

const SKIN_KEY = "wordkeep-skin";
const MODE_KEY = "wordkeep-mode";
const LEGACY_MODE_KEY = "wordkeep-theme";

type ThemeContextValue = {
  skin: SkinId;
  mode: ThemeMode;
  setSkin: (skin: SkinId) => void;
  setMode: (mode: ThemeMode) => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Private browsing can reject writes; the in-memory theme still applies.
  }
}

function initialSkin(): SkinId {
  if (typeof window === "undefined") return DEFAULT_SKIN;
  // A saved skin always wins; retired ids are aliased to their closest living
  // skin, and Album is the fallback for a new device or an invalid value. The
  // layout effect persists the resolved id after mount.
  const saved = readStorage(SKIN_KEY);
  return resolveSkinId(saved) ?? DEFAULT_SKIN;
}

function initialMode(): ThemeMode {
  if (typeof window === "undefined") return "light";
  const saved = readStorage(MODE_KEY);
  if (isThemeMode(saved)) return saved;
  // Migrate the single light/dark preference written before skins existed.
  const legacy = readStorage(LEGACY_MODE_KEY);
  if (isThemeMode(legacy)) return legacy;
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function syncThemeColor(skin: SkinId, mode: ThemeMode) {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) return;
  const background = getComputedStyle(document.documentElement).getPropertyValue("--background").trim();
  const palette = SKINS.find(item => item.id === skin)?.palette[mode];
  meta.content = background || palette?.bg || "#fffdf5";
}

function syncFavicon(skin: SkinId, mode: ThemeMode) {
  const spark = document.querySelector<HTMLLinkElement>("link[data-spark-favicon]");
  if (spark) spark.href = `/icons/favicon-${skin}-${mode}.svg`;
  const alt = document.querySelector<HTMLLinkElement>("link[data-spark-favicon-alt]");
  if (alt) {
    alt.type = "image/png";
    alt.href = `/icons/favicon-${skin}-${mode}.png`;
  }
}

function syncInstallIdentity(skin: SkinId, mode: ThemeMode) {
  const manifest = document.querySelector<HTMLLinkElement>("link[data-spark-manifest]");
  if (manifest) manifest.href = manifestPath(skin, mode);
  const apple = document.querySelector<HTMLLinkElement>("link[data-spark-apple-touch]");
  if (apple) apple.href = appleTouchIconPath(skin, mode);
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [skin, setSkinState] = useState<SkinId>(initialSkin);
  const [mode, setMode] = useState<ThemeMode>(initialMode);

  const setSkin = useCallback((next: SkinId) => {
    setSkinState(next);
  }, []);

  // Fetch the new skin's families as soon as it is chosen; Album needs none.
  useEffect(() => {
    ensureSkinFonts(skin);
  }, [skin]);

  // useLayoutEffect keeps the attributes in sync before paint; index.html also
  // applies the saved skin and mode synchronously so there is never a flash.
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.skin = skin;
    root.classList.toggle("dark", mode === "dark");
    root.style.colorScheme = mode;
    writeStorage(SKIN_KEY, skin);
    writeStorage(MODE_KEY, mode);
    try {
      window.localStorage.removeItem(LEGACY_MODE_KEY);
    } catch {
      // Ignore storage cleanup failures.
    }
    syncThemeColor(skin, mode);
    syncFavicon(skin, mode);
    syncInstallIdentity(skin, mode);
  }, [skin, mode]);

  const value = useMemo<ThemeContextValue>(() => ({
    skin,
    mode,
    setSkin,
    setMode,
  }), [skin, mode, setSkin]);

  return <ThemeContext value={value}>{children}</ThemeContext>;
}

export function useTheme() {
  const context = use(ThemeContext);
  if (!context) throw new Error("useTheme must be used inside ThemeProvider.");
  return context;
}
