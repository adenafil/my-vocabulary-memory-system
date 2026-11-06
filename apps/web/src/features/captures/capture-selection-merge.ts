import type { Capture } from "@/types/api";
import { MAX_MERGE_FRAMES } from "./capture-api";

export type CaptureMergePlan = {
  /** The earliest cue in story order; it keeps its row and image. */
  target: Capture;
  /** Later cues folded into the target, in story order. */
  sources: Capture[];
  /** Every capture in the plan, earliest first. */
  ordered: Capture[];
  units: "frames" | "moments";
};

export type CaptureMergeEligibility = {
  plan: CaptureMergePlan | null;
  /** User-facing reason when a selection of two or more cannot be merged. */
  reason: string | null;
};

function sessionKey(capture: Capture): string {
  return capture.captureSessionId ?? "no-session";
}

function isAlreadyMerged(capture: Capture): boolean {
  // Public image captures report 1 frame at minimum; a value above 1 means a
  // previous merge already owns this row.
  return (capture.frameCount ?? 0) > 1;
}

/**
 * Plans the one merge shape the API accepts from a multi-capture selection:
 * adjacent cues of the same kind from one video import and one Session.
 * Returns a reason instead of a plan when the selection is close but invalid,
 * so the selection bar can explain why the Merge action is missing.
 */
export function planCaptureSelectionMerge(captures: Capture[]): CaptureMergeEligibility {
  if (captures.length < 2) return { plan: null, reason: null };
  if (captures.length > MAX_MERGE_FRAMES) {
    return { plan: null, reason: `Choose at most ${MAX_MERGE_FRAMES} captures per merge.` };
  }
  if (captures.some((capture) => capture.kind === "text")) {
    return { plan: null, reason: "Text captures cannot be merged." };
  }
  if (captures.some((capture) => capture.kind !== captures[0]!.kind)) {
    return { plan: null, reason: "Merge frames with frames, or moments with moments." };
  }
  if (captures.some(isAlreadyMerged)) {
    return { plan: null, reason: "Split a merged capture before merging it again." };
  }
  if (new Set(captures.map(sessionKey)).size > 1) {
    return { plan: null, reason: "Merge only works within one Session." };
  }

  const importIds = new Set(captures.map((capture) => capture.videoImportId ?? null));
  if (importIds.size !== 1 || importIds.has(null)) {
    return { plan: null, reason: "Choose captures from the same video." };
  }

  const positions = captures.map((capture) => capture.videoCuePosition);
  if (positions.some((position) => position === null || position === undefined || !Number.isInteger(position))) {
    return { plan: null, reason: "Only frames or moments from a video can be merged." };
  }

  const ordered = [...captures].sort((left, right) => left.videoCuePosition! - right.videoCuePosition!);
  for (let index = 1; index < ordered.length; index += 1) {
    if (ordered[index]!.videoCuePosition !== ordered[index - 1]!.videoCuePosition! + 1) {
      return { plan: null, reason: "Merge needs adjacent captures without gaps." };
    }
  }

  const first = ordered[0]!;
  return {
    plan: {
      target: first,
      sources: ordered.slice(1),
      ordered,
      units: first.kind === "moment" ? "moments" : "frames",
    },
    reason: null,
  };
}
