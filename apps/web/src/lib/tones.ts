import type { CaptureStatus, Recognition } from "@/types/api";

/**
 * Semantic sticker tones with fixed jobs; see the direction contract in the
 * surface brief. These are the only tones that may carry state meaning.
 */
export type StickerTone = "yellow" | "pink" | "lime" | "purple" | "cyan" | "red" | "paper" | "ivory";

/**
 * Decorative session-card fills. They rotate by card position so the Sessions
 * page reads like a sticker album, and never carry status or recognition
 * meaning. Keep these out of semantic surfaces.
 */
export type SessionTone = "yellow" | "pink" | "lime" | "cyan" | "purple" | "orange" | "teal" | "rose" | "indigo" | "mint" | "peach" | "sand";

export type Tone = StickerTone | SessionTone;

/** The five sticker fills that may ride on semantic chrome. */
export const SEMANTIC_TONES = ["yellow", "pink", "lime", "cyan", "purple"] as const satisfies readonly StickerTone[];

/**
 * The twelve session-card fills. The order separates near hues (pink/rose,
 * lime/mint, cyan/indigo) so neighbouring cards never read as a duplicate.
 */
export const SESSION_TONES = ["yellow", "pink", "lime", "cyan", "purple", "orange", "teal", "rose", "indigo", "mint", "peach", "sand"] as const satisfies readonly SessionTone[];

/** Stable rotation with a safe wrap for negative or non-finite indexes. */
export function sessionToneForIndex(index: number): SessionTone {
  const length = SESSION_TONES.length;
  const safeIndex = Number.isFinite(index) ? Math.trunc(index) : 0;
  return SESSION_TONES[((safeIndex % length) + length) % length]!;
}

export const TONE_BG: Record<Tone, string> = {
  yellow: "bg-sticker-yellow",
  pink: "bg-sticker-pink",
  lime: "bg-sticker-lime",
  purple: "bg-sticker-purple",
  cyan: "bg-sticker-cyan",
  orange: "bg-sticker-orange",
  teal: "bg-sticker-teal",
  rose: "bg-sticker-rose",
  indigo: "bg-sticker-indigo",
  mint: "bg-sticker-mint",
  peach: "bg-sticker-peach",
  sand: "bg-sticker-sand",
  red: "bg-destructive",
  paper: "bg-card",
  ivory: "bg-sticker-ivory",
};

/** Text/border color that stays dark on the always-light sticker fills, in both themes. */
export const TONE_INK: Record<Tone, string> = {
  yellow: "border-sticker-ink text-sticker-ink",
  pink: "border-sticker-ink text-sticker-ink",
  lime: "border-sticker-ink text-sticker-ink",
  purple: "border-sticker-ink text-sticker-ink",
  cyan: "border-sticker-ink text-sticker-ink",
  orange: "border-sticker-ink text-sticker-ink",
  teal: "border-sticker-ink text-sticker-ink",
  rose: "border-sticker-ink text-sticker-ink",
  indigo: "border-sticker-ink text-sticker-ink",
  mint: "border-sticker-ink text-sticker-ink",
  peach: "border-sticker-ink text-sticker-ink",
  sand: "border-sticker-ink text-sticker-ink",
  red: "border-sticker-ink text-destructive-foreground",
  paper: "border-ink text-foreground",
  ivory: "border-sticker-ink text-sticker-ink",
};

export const TONE_SOFT: Record<Tone, string> = {
  yellow: "bg-sticker-yellow/35",
  pink: "bg-sticker-pink/25",
  lime: "bg-sticker-lime/30",
  purple: "bg-sticker-purple/25",
  cyan: "bg-sticker-cyan/25",
  orange: "bg-sticker-orange/30",
  teal: "bg-sticker-teal/30",
  rose: "bg-sticker-rose/30",
  indigo: "bg-sticker-indigo/30",
  mint: "bg-sticker-mint/30",
  peach: "bg-sticker-peach/30",
  sand: "bg-sticker-sand/35",
  red: "bg-destructive/15",
  paper: "bg-card",
  ivory: "bg-sticker-ivory",
};

export function captureStatusTone(status: CaptureStatus): StickerTone {
  switch (status) {
    case "inbox": return "pink";
    case "in_progress": return "yellow";
    case "curated": return "lime";
    case "archived": return "purple";
  }
}

export const captureStatusLabel: Record<CaptureStatus, string> = {
  inbox: "Inbox",
  in_progress: "In progress",
  curated: "Curated",
  archived: "Archived",
};

export function recognitionTone(value: Recognition | null): StickerTone {
  switch (value) {
    case "unknown": return "red";
    case "familiar": return "cyan";
    case "uncertain": return "yellow";
    case "known": return "lime";
    default: return "paper";
  }
}

export const recognitionLabel: Record<Recognition, string> = {
  unknown: "Unknown",
  familiar: "Familiar",
  uncertain: "Uncertain",
  known: "Known",
};
