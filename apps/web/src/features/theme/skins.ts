export type SkinId = "terminal" | "album" | "broadsheet" | "claude" | "cinema" | "sakura";
/** The register actually rendered after resolving the user's preference. */
export type ThemeMode = "light" | "dark";
/** What the user chose: follow the device, or pin a register. */
export type ThemePreference = ThemeMode | "system";

export type SkinPalette = {
  /** Page ground behind everything. */
  bg: string;
  /** Raised card / panel surface. */
  surface: string;
  /** Hairline or ink outline. */
  line: string;
  /** Primary text. */
  text: string;
  /** Quiet text. */
  muted: string;
  /** Working accent (primary buttons, active navigation). */
  accent: string;
  /** Text that sits on the accent. */
  accentInk: string;
  /** Secondary signal used for focus rings and small marks. */
  signal: string;
};

export type SkinPreview = {
  /** Preview-only: the face used for the sample UI. */
  fontFamily: string;
  /** Preview-only: outer corner radius. */
  radius: number;
  /** Preview-only: how the sample card sits on its ground. */
  shadow: "none" | "hard" | "soft";
  /** Preview-only: the tiny label in the sample chrome. */
  label: string;
  /** Preview-only: chip geometry. */
  chipRadius: number;
};

export type SkinDefinition = {
  id: SkinId;
  name: string;
  tagline: string;
  description: string;
  preview: SkinPreview;
  palette: Record<ThemeMode, SkinPalette>;
};

/**
 * The registry the Appearance dialog renders from. Adding a skin means:
 *   1. a light + dark token block in globals.css,
 *   2. one entry here,
 *   3. a matching SKIN_ICONS entry in appearance-dialog.tsx,
 *   4. the id in index.html's inline allowlist and theme-color map,
 *   5. PALETTES, CSS_SELECTORS, and SKIN_ORDER in scripts/generate-icons.py,
 *      then rerunning it to emit icons/favicon-{skin}-{mode}.{svg,png}.
 */
export const SKINS: readonly SkinDefinition[] = [
  {
    id: "sakura",
    name: "Sakura",
    tagline: "Petals by day, lanterns by night",
    description: "A living Japanese study journal: branches bloom, petals drift on the wind, and paper lanterns light the plum night.",
    preview: {
      fontFamily: '"Lora Variable", "Iowan Old Style", Georgia, serif',
      radius: 18,
      shadow: "soft",
      label: "sakura",
      chipRadius: 999,
    },
    palette: {
      light: {
        bg: "#fff7f5",
        surface: "#fffcfa",
        line: "#e8cbd1",
        text: "#40343b",
        muted: "#7a5863",
        accent: "#d98fa3",
        accentInk: "#40343b",
        signal: "#64745d",
      },
      dark: {
        bg: "#1b1726",
        surface: "#241e31",
        line: "#453a54",
        text: "#f4e8ec",
        muted: "#b9a7b4",
        accent: "#e3a3b5",
        accentInk: "#2b1c24",
        signal: "#e7b47c",
      },
    },
  },
  {
    id: "claude",
    name: "Claude",
    tagline: "White paper, one terracotta spark",
    description: "A quiet conversation desk: a clean white canvas, white sheet cards, serif statements, a quiet sans interface, an ink action, and one terracotta spark.",
    preview: {
      fontFamily: '"Source Sans 3 Variable", "Source Sans 3", "Aptos", "Segoe UI", sans-serif',
      radius: 12,
      shadow: "soft",
      label: "claude",
      chipRadius: 999,
    },
    palette: {
      light: {
        bg: "#fafafa",
        surface: "#ffffff",
        line: "#e7e7e4",
        text: "#141413",
        muted: "#666666",
        accent: "#141413",
        accentInk: "#faf9f5",
        signal: "#a94f2f",
      },
      dark: {
        bg: "#1f1e1d",
        surface: "#30302e",
        line: "#3d3d3a",
        text: "#faf9f5",
        muted: "#b8b5ac",
        accent: "#faf9f5",
        accentInk: "#141413",
        signal: "#ef9d7c",
      },
    },
  },
  {
    id: "terminal",
    name: "Terminal",
    tagline: "Signal over stickers",
    description: "Hairline grid, mono labels, and lime-on-charcoal signal accents.",
    preview: {
      fontFamily: "var(--font-mono)",
      radius: 3,
      shadow: "none",
      label: "~/wordkeep",
      chipRadius: 1,
    },
    palette: {
      light: {
        bg: "#f4f7f2",
        surface: "#ffffff",
        line: "#c3d0c4",
        text: "#101a13",
        muted: "#58695c",
        accent: "#a3e635",
        accentInk: "#0a140c",
        signal: "#0f766e",
      },
      dark: {
        bg: "#080d0a",
        surface: "#0e1511",
        line: "#24362a",
        text: "#d9e6da",
        muted: "#8aa091",
        accent: "#b7ff3c",
        accentInk: "#071007",
        signal: "#5eead4",
      },
    },
  },
  {
    id: "album",
    name: "Album",
    tagline: "Ink, paper, hard edges",
    description: "Strict neubrutalism: square corners, 3px ink outlines, hard offset shadows, flat canonical stickers, and a graph-paper ground.",
    preview: {
      fontFamily: '"Bebas Neue", "Arial Narrow", var(--font-sans)',
      radius: 0,
      shadow: "hard",
      label: "album",
      chipRadius: 0,
    },
    palette: {
      light: {
        bg: "#fffdf5",
        surface: "#ffffff",
        line: "#000000",
        text: "#000000",
        muted: "#4a4a4a",
        accent: "#ffd23f",
        accentInk: "#000000",
        signal: "#000000",
      },
      dark: {
        bg: "#0a0a0a",
        surface: "#141414",
        line: "#fffdf5",
        text: "#fffdf5",
        muted: "#b8b5ac",
        accent: "#ffd23f",
        accentInk: "#000000",
        signal: "#fffdf5",
      },
    },
  },
  {
    id: "broadsheet",
    name: "Broadsheet",
    tagline: "All the words fit to print",
    description: "A daily paper for your vocabulary: a blackletter masthead, serif headlines, hairline rules, and one news-blue accent.",
    preview: {
      fontFamily: '"Newsreader Variable", "Iowan Old Style", Georgia, serif',
      radius: 2,
      shadow: "none",
      label: "broadsheet",
      chipRadius: 2,
    },
    palette: {
      light: {
        bg: "#ffffff",
        surface: "#ffffff",
        line: "#e2e2e2",
        text: "#121212",
        muted: "#666666",
        accent: "#121212",
        accentInk: "#ffffff",
        signal: "#326891",
      },
      dark: {
        bg: "#121212",
        surface: "#1a1a1a",
        line: "#333333",
        text: "#f2f2f2",
        muted: "#a3a3a3",
        accent: "#f2f2f2",
        accentInk: "#121212",
        signal: "#9ab8d8",
      },
    },
  },
  {
    id: "cinema",
    name: "Cinema",
    tagline: "Keep the scene, keep the words",
    description: "A private screening room: warm black, amber projector light, cream subtitles, and a velvet-red signal.",
    preview: {
      fontFamily: '"Bebas Neue", "Arial Narrow", var(--font-sans)',
      radius: 12,
      shadow: "soft",
      label: "cinema",
      chipRadius: 999,
    },
    palette: {
      light: {
        bg: "#f2e7d5",
        surface: "#fbf4e7",
        line: "#d7c4a7",
        text: "#271c13",
        muted: "#6f5b47",
        accent: "#9a511c",
        accentInk: "#fff7ea",
        signal: "#a83a2d",
      },
      dark: {
        bg: "#0d0907",
        surface: "#17110d",
        line: "#3a2d22",
        text: "#f4e6d1",
        muted: "#b9a68f",
        accent: "#e9b366",
        accentInk: "#1b1108",
        signal: "#d75b48",
      },
    },
  },
] as const;

export const DEFAULT_SKIN: SkinId = "album";

export function isSkinId(value: string | null): value is SkinId {
  return SKINS.some(skin => skin.id === value);
}

/**
 * Retired skins keep their visitors on the closest living skin instead of
 * dropping them back to Album. Editorial's paper-and-serif manner is the
 * direct ancestor of Broadsheet; Studio's warm paper and Midnight's calm
 * charcoal both live on in Claude's warm desk.
 */
const LEGACY_SKIN_ALIASES: Readonly<Record<string, SkinId>> = { editorial: "broadsheet", studio: "claude", midnight: "claude" };

export function resolveSkinId(value: string | null): SkinId | null {
  if (isSkinId(value)) return value;
  return value ? LEGACY_SKIN_ALIASES[value] ?? null : null;
}

export function isThemeMode(value: string | null): value is ThemeMode {
  return value === "light" || value === "dark";
}

export function isThemePreference(value: string | null): value is ThemePreference {
  return isThemeMode(value) || value === "system";
}
