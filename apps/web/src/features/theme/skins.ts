export type SkinId = "terminal" | "album" | "garden" | "editorial" | "studio" | "cinema" | "midnight" | "sakura";
export type ThemeMode = "light" | "dark";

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
    id: "studio",
    name: "Studio",
    tagline: "Warm, quiet study",
    description: "Warm paper, white cards, sage actions, and color only where it means something.",
    preview: {
      fontFamily: "var(--font-sans)",
      radius: 24,
      shadow: "soft",
      label: "studio",
      chipRadius: 999,
    },
    palette: {
      light: {
        bg: "#f7f6f0",
        surface: "#ffffff",
        line: "#e1ded2",
        text: "#253028",
        muted: "#66705f",
        accent: "#486b52",
        accentInk: "#ffffff",
        signal: "#9a5b3d",
      },
      dark: {
        bg: "#151a15",
        surface: "#1d231c",
        line: "#343b32",
        text: "#e8eae1",
        muted: "#a3ab9d",
        accent: "#b4d0ae",
        accentInk: "#162014",
        signal: "#d9a27c",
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
    tagline: "Ink, paper, stickers",
    description: "The original sticker album: thick ink outlines, hard shadows, bright paper.",
    preview: {
      fontFamily: "var(--font-sans)",
      radius: 10,
      shadow: "hard",
      label: "album",
      chipRadius: 6,
    },
    palette: {
      light: {
        bg: "#fbf4e4",
        surface: "#fffdf6",
        line: "#1b1713",
        text: "#1b1713",
        muted: "#6b6046",
        accent: "#ffd43b",
        accentInk: "#1b1713",
        signal: "#e0447c",
      },
      dark: {
        bg: "#211c16",
        surface: "#2b2418",
        line: "#5a5142",
        text: "#f7eeda",
        muted: "#b5a684",
        accent: "#ffd43b",
        accentInk: "#1b1713",
        signal: "#ff8cb8",
      },
    },
  },
  {
    id: "garden",
    name: "Garden",
    tagline: "A playful language garden",
    description: "Soft sky, coral, butter, and mint. Rounded surfaces and gentle shadows for daily growth.",
    preview: {
      fontFamily: '"Nunito Variable", var(--font-sans)',
      radius: 14,
      shadow: "soft",
      label: "garden",
      chipRadius: 999,
    },
    palette: {
      light: {
        bg: "#eef8fc",
        surface: "#ffffff",
        line: "#6792a1",
        text: "#17313d",
        muted: "#5c7480",
        accent: "#5db8e6",
        accentInk: "#0d2a35",
        signal: "#d95443",
      },
      dark: {
        bg: "#0b1a22",
        surface: "#122833",
        line: "#527d8c",
        text: "#eaf7f8",
        muted: "#a9c6d0",
        accent: "#7fd0f5",
        accentInk: "#06222e",
        signal: "#ff9a86",
      },
    },
  },
  {
    id: "editorial",
    name: "Editorial",
    tagline: "Paper, serif, one blue ink",
    description: "A quiet journal: warm paper, large serif titles, hairline rules, and a single ink-blue accent.",
    preview: {
      fontFamily: '"Newsreader Variable", "Iowan Old Style", Georgia, serif',
      radius: 12,
      shadow: "soft",
      label: "editorial",
      chipRadius: 999,
    },
    palette: {
      light: {
        bg: "#f5f2ea",
        surface: "#fbfaf6",
        line: "#ded7c7",
        text: "#222222",
        muted: "#6f6a5f",
        accent: "#4263eb",
        accentInk: "#ffffff",
        signal: "#3550c7",
      },
      dark: {
        bg: "#191816",
        surface: "#22201c",
        line: "#3a352d",
        text: "#ece8df",
        muted: "#a39b8c",
        accent: "#8ea1ff",
        accentInk: "#141725",
        signal: "#b9c4ff",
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
  {
    id: "midnight",
    name: "Midnight",
    tagline: "Quiet hours, clear thoughts",
    description: "A calm room after hours: soft charcoal, generous rounded surfaces, one lime action, and a moonlight focus.",
    preview: {
      fontFamily: "var(--font-sans)",
      radius: 18,
      shadow: "soft",
      label: "midnight",
      chipRadius: 999,
    },
    palette: {
      light: {
        bg: "#eef1ee",
        surface: "#ffffff",
        line: "#d7ded8",
        text: "#121916",
        muted: "#5f6b64",
        accent: "#b8e63a",
        accentInk: "#0d1507",
        signal: "#4a6288",
      },
      dark: {
        bg: "#0f1110",
        surface: "#191c1a",
        line: "#2b302d",
        text: "#e9ece8",
        muted: "#9aa39d",
        accent: "#c8f31e",
        accentInk: "#0b1406",
        signal: "#9db8e8",
      },
    },
  },
] as const;

export const DEFAULT_SKIN: SkinId = "sakura";

export function isSkinId(value: string | null): value is SkinId {
  return SKINS.some(skin => skin.id === value);
}

export function isThemeMode(value: string | null): value is ThemeMode {
  return value === "light" || value === "dark";
}
