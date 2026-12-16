import { createContext, use, useCallback, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { appleTouchIconPath, manifestPath } from "./pwa-assets";
import { ensureSkinFonts } from "./skin-fonts";
import { DEFAULT_SKIN, isThemeMode, isThemePreference, resolveSkinId, SKINS, type SkinId, type ThemeMode, type ThemePreference } from "./skins";

const SKIN_KEY = "wordkeep-skin";
const MODE_KEY = "wordkeep-mode";
const LEGACY_MODE_KEY = "wordkeep-theme";
const SYSTEM_QUERY = "(prefers-color-scheme: dark)";

type ThemeContextValue = {
  skin: SkinId;
  /** The resolved register, safe to use for palettes, favicons, and toasts. */
  mode: ThemeMode;
  /** The stored choice. "system" follows the device and stores no mode key. */
  preference: ThemePreference;
  setSkin: (skin: SkinId) => void;
  setPreference: (preference: ThemePreference) => void;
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

function removeStorage(key: string) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage cleanup failures.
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

function initialPreference(): ThemePreference {
  if (typeof window === "undefined") return "system";
  const saved = readStorage(MODE_KEY);
  if (isThemePreference(saved)) return saved;
  // Migrate the single light/dark preference written before skins existed.
  const legacy = readStorage(LEGACY_MODE_KEY);
  if (isThemeMode(legacy)) return legacy;
  return "system";
}

function systemPrefersDark(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia(SYSTEM_QUERY).matches;
}

function syncColorScheme(preference: ThemePreference) {
  // "System" stays `light dark` so the browser keeps following the OS even if
  // the app's JavaScript never runs. Pinned modes are literal overrides.
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) meta.content = preference === "system" ? "light dark" : preference;
}

function syncThemeColor(skin: SkinId, mode: ThemeMode) {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) return;
  const styles = getComputedStyle(document.documentElement);
  const background = styles.getPropertyValue("--page-background").trim() || styles.getPropertyValue("--background").trim();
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
  const [preference, setPreferenceState] = useState<ThemePreference>(initialPreference);
  const [systemDark, setSystemDark] = useState(systemPrefersDark);
  const mode: ThemeMode = preference === "system" ? (systemDark ? "dark" : "light") : preference;

  const setSkin = useCallback((next: SkinId) => {
    setSkinState(next);
  }, []);

  // The system register can change at any time (including at sunset). Keep the
  // resolved mode current even while an explicit override is pinned; it is
  // what the System option reports and what applies when the user returns to it.
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia(SYSTEM_QUERY);
    setSystemDark(media.matches);
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  // Another tab may change the skin or register. Mirror it here without
  // writing storage back, so both tabs stay on the same appearance.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === SKIN_KEY) {
        setSkinState(resolveSkinId(event.newValue) ?? DEFAULT_SKIN);
        return;
      }
      if (event.key === MODE_KEY) {
        setPreferenceState(isThemePreference(event.newValue) ? event.newValue : "system");
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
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
    writeStorage(SKIN_KEY, skin);
    // No stored mode means "follow the device"; this is the documented way to
    // return to System and it keeps a later OS change effective.
    if (preference === "system") removeStorage(MODE_KEY);
    else writeStorage(MODE_KEY, preference);
    removeStorage(LEGACY_MODE_KEY);
    syncColorScheme(preference);
    syncThemeColor(skin, mode);
    syncFavicon(skin, mode);
    syncInstallIdentity(skin, mode);
  }, [skin, mode, preference]);

  const value = useMemo<ThemeContextValue>(() => ({
    skin,
    mode,
    preference,
    setSkin,
    setPreference: setPreferenceState,
  }), [skin, mode, preference, setSkin]);

  return <ThemeContext value={value}>{children}</ThemeContext>;
}

export function useTheme() {
  const context = use(ThemeContext);
  if (!context) throw new Error("useTheme must be used inside ThemeProvider.");
  return context;
}
