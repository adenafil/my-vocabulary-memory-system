import { MagnifyingGlass, X } from "@phosphor-icons/react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CAPTURE_SEARCH_MAX_LENGTH, CAPTURE_SEARCH_MIN_LENGTH } from "./use-capture-search";

type CaptureSearchFieldProps = {
  id: string;
  query: string;
  onQueryChange: (value: string) => void;
  onClear: () => void;
  busy?: boolean;
  /** Result count or other status shown below the field once a search is active. */
  summary?: string;
  className?: string;
};

export function CaptureSearchField({ id, query, onQueryChange, onClear, busy = false, summary, className = "" }: CaptureSearchFieldProps) {
  const trimmed = query.trim();
  const needsMoreCharacters = trimmed.length > 0 && trimmed.length < CAPTURE_SEARCH_MIN_LENGTH;
  const hint = needsMoreCharacters ? "Type one more character to search." : summary;
  const hintId = hint ? `${id}-hint` : undefined;

  return <div className={className}>
    <div className="flex min-h-5 items-center justify-between gap-3">
      <Label htmlFor={id}>Search text</Label>
      <span aria-live="polite" className="font-mono text-[0.6875rem] uppercase tracking-[0.12em] text-muted-foreground">{busy ? "Searching…" : ""}</span>
    </div>
    <div className="relative mt-2">
      <MagnifyingGlass className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
      <Input
        id={id}
        className="pl-10 pr-11"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={CAPTURE_SEARCH_MAX_LENGTH}
        placeholder="Search context or capture text…"
        value={query}
        aria-describedby={hintId}
        onChange={event => onQueryChange(event.target.value)}
      />
      {query && <button type="button" className="absolute right-1 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/40" aria-label="Clear search text" onClick={onClear}><X weight="bold" /></button>}
    </div>
    {hint && <p id={hintId} className="mt-2 text-xs leading-relaxed text-muted-foreground">{hint}</p>}
  </div>;
}
