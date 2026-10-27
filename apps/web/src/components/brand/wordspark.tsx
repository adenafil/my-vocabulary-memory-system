import { WORDSPARK_PATH_FULL, WORDSPARK_TILE } from "./wordspark-paths";

type WordsparkProps = {
  className?: string;
  /** Accessible name for standalone use; omit when the mark sits beside its own text. */
  label?: string | undefined;
};

/**
 * The Wordspark bloom: ten seeded petals radiating from the heart — each one
 * a word encounter, the north petal pulled slightly longer as a bookmark echo.
 * The mark rides `currentColor`, so a `text-*` class recolors it with whatever
 * the active skin applies; the tile variant rides the ink and spark-bloom
 * tokens directly. Both stay in sync with the generated PNGs and favicons
 * through apps/web/scripts/generate-icons.py — never edit the path data or
 * tile box by hand.
 * Both are decorative by default; pass `label` when the mark stands alone.
 */
export function WordsparkMark({ className, label }: WordsparkProps) {
  return <svg viewBox="0 0 512 512" role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true} className={className}>
    <path d={WORDSPARK_PATH_FULL} fill="currentColor" />
  </svg>;
}

/** The bloom on its ink tile — the app-icon look, recolored by the skin. */
export function WordsparkTile({ className, label }: WordsparkProps) {
  return <svg viewBox="0 0 512 512" role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true} className={className}>
    <rect {...WORDSPARK_TILE} fill="var(--ink)" />
    <path d={WORDSPARK_PATH_FULL} fill="var(--spark-bloom, var(--primary))" />
  </svg>;
}
