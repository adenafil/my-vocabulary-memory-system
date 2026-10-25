import { createContext, use, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { DEFAULT_SKIN, isSkinId, isThemeMode, SKINS, type SkinId, type ThemeMode } from "./skins";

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
  const saved = readStorage(SKIN_KEY);
  return isSkinId(saved) ? saved : DEFAULT_SKIN;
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
  meta.content = background || palette?.bg || "#f7f6f0";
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

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [skin, setSkin] = useState<SkinId>(initialSkin);
  const [mode, setMode] = useState<ThemeMode>(initialMode);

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
  }, [skin, mode]);

  const value = useMemo<ThemeContextValue>(() => ({
    skin,
    mode,
    setSkin,
    setMode,
  }), [skin, mode]);

  return <ThemeContext value={value}>{children}</ThemeContext>;
}

export function useTheme() {
  const context = use(ThemeContext);
  if (!context) throw new Error("useTheme must be used inside ThemeProvider.");
  return context;
}
