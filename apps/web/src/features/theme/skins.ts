export type SkinId = "terminal" | "album" | "garden";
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

export type SkinDefinition = {
  id: SkinId;
  name: string;
  tagline: string;
  description: string;
  /** Preview-only hint: draw the sample UI in mono. */
  mono: boolean;
  palette: Record<ThemeMode, SkinPalette>;
};

/**
 * The registry the Appearance dialog renders from. Adding a skin means adding a
 * token block in globals.css and one entry here — no dialog changes.
 */
export const SKINS: readonly SkinDefinition[] = [
  {
    id: "terminal",
    name: "Terminal",
    tagline: "Signal over stickers",
    description: "Hairline grid, mono labels, and lime-on-charcoal signal accents.",
    mono: true,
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
    mono: false,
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
    mono: false,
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
] as const;

export const DEFAULT_SKIN: SkinId = "terminal";

export function isSkinId(value: string | null): value is SkinId {
  return SKINS.some(skin => skin.id === value);
}

export function isThemeMode(value: string | null): value is ThemeMode {
  return value === "light" || value === "dark";
}
