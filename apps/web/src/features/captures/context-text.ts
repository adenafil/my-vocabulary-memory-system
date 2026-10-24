export type ContextMergeAction = "fill" | "append" | "unchanged";

export type ContextMergeResult = {
  value: string;
  action: ContextMergeAction;
};

function normalized(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

/**
 * Merge an OCR extraction into the current Context draft without overwriting
 * anything the user already wrote. An empty Context is filled, an existing one
 * gets the extraction appended, and an exact repeat is left untouched.
 */
export function mergeOcrContext(current: string, extracted: string): ContextMergeResult {
  const next = extracted.trim();
  if (!next) return { value: current, action: "unchanged" };

  const existing = current.trim();
  if (!existing) return { value: next, action: "fill" };
  if (normalized(existing) === normalized(next)) return { value: current, action: "unchanged" };

  return { value: `${existing}\n${next}`, action: "append" };
}
