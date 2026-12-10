import type { SkinId } from "./skins";

/**
 * Album is the default skin and owns the eager font imports in main.tsx.
 * Every other family is fetched only when a skin that uses it is selected.
 * The CSS chunks are tiny and font-display: swap keeps the fallback readable
 * while they arrive.
 */
const loaders = {
  spaceGrotesk: () => import("@fontsource-variable/space-grotesk/wght.css"),
  ibmPlexMono: () => Promise.all([
    import("@fontsource/ibm-plex-mono/latin-400.css"),
    import("@fontsource/ibm-plex-mono/latin-600.css"),
    import("@fontsource/ibm-plex-mono/latin-700.css"),
  ]),
  // The standard files carry the optical-size axis (6–72), so Broadsheet's
  // `font-optical-sizing: auto` can actually sharpen headlines and settle body
  // copy. The weight-only files left that axis inert.
  newsreader: () => Promise.all([
    import("@fontsource-variable/newsreader/standard.css"),
    import("@fontsource-variable/newsreader/standard-italic.css"),
  ]),
  lora: () => import("@fontsource-variable/lora/wght.css"),
  // Claude's UI sans and editorial serif. Source Serif's standard files keep
  // the optical-size axis live so headings sharpen and prose settles.
  sourceSans: () => Promise.all([
    import("@fontsource-variable/source-sans-3/wght.css"),
    import("@fontsource-variable/source-sans-3/wght-italic.css"),
  ]),
  sourceSerif: () => Promise.all([
    import("@fontsource-variable/source-serif-4/standard.css"),
    import("@fontsource-variable/source-serif-4/standard-italic.css"),
  ]),
  libreFranklin: () => import("@fontsource-variable/libre-franklin/wght.css"),
  unifrakturMaguntia: () => import("@fontsource/unifrakturmaguntia/latin-400.css"),
} satisfies Record<string, () => Promise<unknown>>;

type FontKey = keyof typeof loaders;

const skinFonts: Record<SkinId, FontKey[]> = {
  album: [],
  terminal: ["spaceGrotesk", "ibmPlexMono"],
  broadsheet: ["libreFranklin", "ibmPlexMono", "newsreader", "unifrakturMaguntia"],
  claude: ["sourceSans", "sourceSerif"],
  cinema: ["spaceGrotesk", "ibmPlexMono"],
  sakura: ["spaceGrotesk", "ibmPlexMono", "lora"],
};

const pending = new Map<FontKey, Promise<unknown>>();

function load(key: FontKey) {
  const existing = pending.get(key);
  if (existing) return existing;
  const request = loaders[key]().catch(() => undefined);
  pending.set(key, request);
  return request;
}

/** Warm the families a skin needs. Safe to call repeatedly. */
export function ensureSkinFonts(skin: SkinId) {
  for (const key of skinFonts[skin]) void load(key);
}
