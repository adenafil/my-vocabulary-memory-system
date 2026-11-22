import { CaretDown, Check, MagnifyingGlass, PushPin, SpinnerGap } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { isImeComposing, isImeConfirmingEnter } from "@/lib/ime";
import { cn } from "@/lib/utils";
import type { CaptureSession } from "@/types/api";
import { getSession, listSessions } from "./session-api";

const MIN_SEARCH_LENGTH = 2;
const RECENT_LIMIT = 8;
const SEARCH_LIMIT = 20;

type SessionOption = {
  id: string | null;
  label: string;
  meta: string;
  pinned: boolean;
};

function sessionLabel(session: CaptureSession) {
  return session.name || session.sourceTitle || "Untitled Session";
}

function sessionMeta(session: CaptureSession) {
  const parts = [session.sourceType, session.sourceTitle, session.sourceDetail]
    .filter((value): value is string => Boolean(value));
  if (session.captureCount !== undefined) {
    parts.push(`${session.captureCount} capture${session.captureCount === 1 ? "" : "s"}`);
  }
  return parts.join(" · ");
}

export function SessionCombobox({ id, value, valueLabel, onChange, disabled = false, label = "Session", emptyLabel = "No Session", emptyOptionLabel = "No Session", emptyOptionMeta = "Detach from any session" }: {
  id?: string;
  value: string | null;
  valueLabel?: string | null;
  onChange: (value: string | null) => void;
  disabled?: boolean;
  label?: string;
  emptyLabel?: string;
  emptyOptionLabel?: string;
  emptyOptionMeta?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  const trimmedQuery = query.trim();
  const canSearch = trimmedQuery.length >= MIN_SEARCH_LENGTH;

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(trimmedQuery), 250);
    return () => window.clearTimeout(timer);
  }, [trimmedQuery]);

  useEffect(() => {
    setActiveIndex(-1);
  }, [trimmedQuery, open]);

  // The trigger needs a label even before the picker opens, so keep the
  // assigned Session cached instead of refetching the whole archive.
  const currentSessionQuery = useQuery({
    queryKey: ["sessions", "detail", value],
    queryFn: () => getSession(value ?? ""),
    enabled: Boolean(value),
    staleTime: 60_000,
  });
  const recentQuery = useQuery({
    queryKey: ["sessions", "recent", RECENT_LIMIT],
    queryFn: ({ signal }) => listSessions({ limit: RECENT_LIMIT, signal }),
    enabled: open && !canSearch,
    staleTime: 30_000,
  });
  const searchQuery = useQuery({
    queryKey: ["sessions", "search", debouncedQuery],
    queryFn: ({ signal }) => listSessions({ query: debouncedQuery, limit: SEARCH_LIMIT, signal }),
    enabled: open && canSearch && debouncedQuery.length >= MIN_SEARCH_LENGTH,
    staleTime: 60_000,
  });

  const currentSession = currentSessionQuery.data?.session;
  const selectedLabel = value
    ? currentSession ? sessionLabel(currentSession) : valueLabel || "Session"
    : emptyLabel;

  // Never show the previous query's matches while the next query is settling.
  const searchSessions = debouncedQuery === trimmedQuery ? searchQuery.data?.sessions ?? [] : [];
  const sourceSessions = canSearch ? searchSessions : recentQuery.data?.sessions ?? [];
  const isWaitingForResults = canSearch && (debouncedQuery !== trimmedQuery || searchQuery.isPending || searchQuery.isFetching);
  const sourcePending = canSearch ? isWaitingForResults : recentQuery.isPending;
  const sourceError = canSearch ? searchQuery.error : recentQuery.error;

  const pinnedOptions: SessionOption[] = [];
  if (value && !sourceSessions.some(session => session.id === value)) {
    pinnedOptions.push({
      id: value,
      label: currentSession ? sessionLabel(currentSession) : valueLabel || "Current session",
      meta: currentSession ? sessionMeta(currentSession) || "Current session" : "Current session",
      pinned: Boolean(currentSession?.pinnedAt),
    });
  }

  const seen = new Set<string | null>();
  const options: SessionOption[] = [
    { id: null, label: emptyOptionLabel, meta: emptyOptionMeta, pinned: false },
    ...pinnedOptions,
    ...sourceSessions.map(session => ({ id: session.id, label: sessionLabel(session), meta: sessionMeta(session), pinned: Boolean(session.pinnedAt) })),
  ].filter(option => {
    if (seen.has(option.id)) return false;
    seen.add(option.id);
    return true;
  });
  const hasPinned = options.some(option => option.pinned);

  useEffect(() => {
    setActiveIndex(current => current >= options.length ? -1 : current);
  }, [options.length]);

  const choose = (option: SessionOption) => {
    if (option.id !== value) onChange(option.id);
    setOpen(false);
    setQuery("");
    setActiveIndex(-1);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (isImeComposing(event)) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (options.length === 0) return;
      setActiveIndex(current => current >= options.length - 1 ? 0 : current + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (options.length === 0) return;
      setActiveIndex(current => current <= 0 ? options.length - 1 : current - 1);
    } else if (event.key === "Enter") {
      if (isImeConfirmingEnter(event)) return;
      // Never let Enter submit the curation form from inside the picker.
      event.preventDefault();
      const option = activeIndex >= 0 ? options[activeIndex] : undefined;
      if (option) choose(option);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
    }
  };

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setQuery("");
      setActiveIndex(-1);
    }
  };

  return <Popover open={open} onOpenChange={onOpenChange}>
    <PopoverTrigger asChild>
      <button
        id={id}
        type="button"
        className="flex min-h-11 w-full min-w-0 items-center justify-between gap-2 overflow-hidden rounded-xl border-2 border-ink bg-input px-3 text-left text-sm outline-none focus-visible:ring-4 focus-visible:ring-ring/50 disabled:opacity-50"
        disabled={disabled}
        aria-label={`${label}: ${selectedLabel}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
      >
        <span className="min-w-0 flex-1 truncate">{selectedLabel}</span>
        <CaretDown className="shrink-0" />
      </button>
    </PopoverTrigger>
    <PopoverContent
      align="start"
      className="flex max-h-[var(--radix-popover-content-available-height,70dvh)] w-[max(var(--radix-popover-trigger-width),min(22rem,calc(100vw-2rem)))] max-w-[calc(100vw-2rem)] flex-col overflow-hidden p-0"
      onOpenAutoFocus={event => { event.preventDefault(); inputRef.current?.focus(); }}
    >
      <div className="border-b-2 border-ink p-2">
        <div className="relative">
          <MagnifyingGlass className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            ref={inputRef}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={open}
            aria-controls={listId}
            aria-activedescendant={activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
            aria-label="Search sessions"
            className="pl-10"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={200}
            placeholder="Search sessions…"
            value={query}
            onChange={event => setQuery(event.target.value)}
            onKeyDown={onKeyDown}
          />
        </div>
      </div>
      <div className="px-3 pb-1 pt-2 font-mono text-[0.6875rem] uppercase tracking-[0.08em] text-muted-foreground">
        {canSearch ? "Search results" : hasPinned ? "Pinned & recent" : "Recent sessions"}
      </div>
      <div id={listId} role="listbox" aria-label="Sessions" className="max-h-64 min-h-0 flex-1 overflow-y-auto overscroll-contain p-1 pt-0">
        {options.map((option, index) => <button
          id={`${listId}-${index}`}
          key={option.id ?? "none"}
          type="button"
          role="option"
          aria-selected={option.id === value}
          className={cn(
            "flex w-full min-w-0 items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm outline-none hover:bg-secondary focus-visible:bg-secondary",
            index === activeIndex && "bg-secondary",
          )}
          onMouseEnter={() => setActiveIndex(index)}
          onClick={() => choose(option)}
        >
          <span className="min-w-0 flex-1">
            <span className="block truncate font-bold">{option.label}</span>
            {option.meta && <span className="mt-0.5 block truncate font-mono text-[0.6875rem] uppercase tracking-[0.06em] text-muted-foreground">{option.meta}</span>}
          </span>
          {option.id === value && <Check weight="bold" className="shrink-0" />}
          {option.pinned && <span role="img" aria-label="Pinned" title="Pinned" className="shrink-0 text-muted-foreground"><PushPin weight="fill" /></span>}
        </button>)}
      </div>
      {sourcePending && <div role="status" className="flex items-center gap-2 border-t-2 border-ink px-3 py-2 text-xs text-muted-foreground"><SpinnerGap className="animate-spin" /> {canSearch ? "Searching sessions…" : "Loading sessions…"}</div>}
      {sourceError && <div role="alert" className="border-t-2 border-ink px-3 py-2 text-xs font-semibold text-destructive">Couldn’t search sessions. Try again.</div>}
      {!sourcePending && !sourceError && sourceSessions.length === 0 && <div className="border-t-2 border-ink px-3 py-2 text-xs text-muted-foreground">{canSearch ? "No matching sessions." : "No sessions yet. Create one from the Sessions page."}</div>}
      <div className="border-t-2 border-ink px-3 py-2 text-[0.6875rem] leading-relaxed text-muted-foreground">
        {canSearch ? "Searching by session name and source details." : "Type at least 2 characters to search."}
      </div>
    </PopoverContent>
  </Popover>;
}
