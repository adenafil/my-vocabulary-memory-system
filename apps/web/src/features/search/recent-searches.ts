const STORAGE_KEY = "wordkeep-recent-searches";
const LIMIT = 5;
const CHANGE_EVENT = "wordkeep-recent-searches-change";

// Keep the list usable for this tab when storage writes are blocked.
let memoryFallback: string[] | null = null;

export function getRecentSearches(): string[] {
  if (memoryFallback) return memoryFallback;
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "[]") as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((value): value is string => typeof value === "string" && value.trim().length > 0).slice(0, LIMIT);
  } catch {
    return [];
  }
}

export function rememberSearch(query: string) {
  const value = query.trim();
  if (!value) return;
  const next = [value, ...getRecentSearches().filter(item => item.toLocaleLowerCase() !== value.toLocaleLowerCase())].slice(0, LIMIT);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    memoryFallback = null;
  } catch {
    memoryFallback = next;
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function subscribeToRecentSearches(onChange: () => void) {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}
