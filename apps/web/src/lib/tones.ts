import type { CaptureStatus, Recognition, ReviewRecognitionFilter } from "@/types/api";

/** Sticker tones with fixed jobs; see the direction contract in the surface brief. */
export type Tone = "yellow" | "pink" | "lime" | "purple" | "cyan" | "red" | "paper" | "ivory";

export const TONE_BG: Record<Tone, string> = {
  yellow: "bg-sticker-yellow",
  pink: "bg-sticker-pink",
  lime: "bg-sticker-lime",
  purple: "bg-sticker-purple",
  cyan: "bg-sticker-cyan",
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
  red: "bg-destructive/15",
  paper: "bg-card",
  ivory: "bg-sticker-ivory",
};

export function captureStatusTone(status: CaptureStatus): Tone {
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

export function recognitionTone(value: Recognition | ReviewRecognitionFilter | null): Tone {
  switch (value) {
    case "unknown": return "red";
    case "familiar": return "cyan";
    case "uncertain": return "yellow";
    case "known": return "lime";
    default: return "paper";
  }
}

export const recognitionLabel: Record<Recognition | ReviewRecognitionFilter, string> = {
  not_assessed: "Not assessed",
  unknown: "Unknown",
  familiar: "Familiar",
  uncertain: "Uncertain",
  known: "Known",
};
