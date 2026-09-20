export type TermsSort = "frequent" | "recent" | "alpha" | "random";

export function parseTermsSort(raw: string | null): TermsSort {
  if (raw === "recent" || raw === "alpha" || raw === "random") return raw;
  return "frequent";
}

export function createShuffleSeed(): string {
  const uuid = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : "";
  const base = uuid ? uuid.replaceAll("-", "") : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  return base.slice(0, 12);
}

/** Builds the next Terms URL params while always keeping the encounter search query. */
export function buildTermsSortParams(current: URLSearchParams, sort: TermsSort, seed?: string): URLSearchParams {
  const next = new URLSearchParams(current);
  if (sort === "frequent") {
    next.delete("sort");
    next.delete("seed");
    return next;
  }
  next.set("sort", sort);
  if (sort === "random") {
    next.set("seed", (seed ?? next.get("seed") ?? createShuffleSeed()).trim() || createShuffleSeed());
  } else {
    next.delete("seed");
  }
  return next;
}
