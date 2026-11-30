import { Clock, MagnifyingGlass, X } from "@phosphor-icons/react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { listSessions } from "@/features/sessions/session-api";
import { searchTerms } from "@/features/terms/term-api";
import { getRecentSearches, rememberSearch, subscribeToRecentSearches } from "./recent-searches";

const MIN_LENGTH = 2;

/**
 * The archive search that belongs to the masthead. It is deliberately
 * separate from the page filter on Sessions: this one crosses stories and
 * dictionary entries, while that one narrows the front page.
 */
export function ArchiveSearchDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const navigate = useNavigate();
  const returnFocus = useRef<HTMLElement | null>(null);
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [recent, setRecent] = useState<string[]>(() => getRecentSearches());
  const value = debounced.trim();
  const enabled = open && value.length >= MIN_LENGTH;

  useEffect(() => {
    if (!open) {
      setQuery("");
      setDebounced("");
    }
  }, [open]);

  useEffect(() => {
    if (query === debounced) return;
    const timer = window.setTimeout(() => setDebounced(query.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [query, debounced]);

  useEffect(() => {
    const refresh = () => setRecent(getRecentSearches());
    refresh();
    return subscribeToRecentSearches(refresh);
  }, []);

  const sessions = useQuery({
    queryKey: ["archive-search", "sessions", value],
    queryFn: ({ signal }) => listSessions({ query: value, limit: 6, signal }),
    enabled,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  });
  const terms = useQuery({
    queryKey: ["archive-search", "terms", value],
    queryFn: ({ signal }) => searchTerms(value, signal),
    enabled,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  });

  const go = (href: string) => {
    if (value) rememberSearch(value);
    onOpenChange(false);
    navigate(href);
  };

  const sessionHits = sessions.data?.sessions ?? [];
  const termHits = terms.data?.terms ?? [];
  const searching = enabled && (sessions.isFetching || terms.isFetching);
  const empty = enabled && !searching && sessionHits.length === 0 && termHits.length === 0;

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent aria-describedby={undefined} onOpenAutoFocus={() => {
      if (document.activeElement instanceof HTMLElement) returnFocus.current = document.activeElement;
    }} onCloseAutoFocus={event => {
      // The masthead button and ⌘K both open this dialog from outside the
      // Radix root, so restore focus to the opener explicitly.
      if (!returnFocus.current?.isConnected) return;
      event.preventDefault();
      returnFocus.current.focus();
    }} className="broadsheet-search-dialog max-sm:inset-x-0 max-sm:top-[env(safe-area-inset-top)] max-sm:bottom-0 max-sm:max-h-none max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:border-x-0 max-sm:border-b-0">
      <DialogHeader className="broadsheet-search-header">
        <DialogTitle className="sr-only">Search the archive</DialogTitle>
        <div className="broadsheet-search-field">
          <MagnifyingGlass weight="bold" aria-hidden />
          <input
            type="search"
            aria-label="Search the archive"
            placeholder="Search stories and the lexicon"
            value={query}
            maxLength={200}
            onChange={event => setQuery(event.target.value)}
          />
          {query && <button type="button" onClick={() => setQuery("")} aria-label="Clear search"><X weight="bold" aria-hidden /></button>}
        </div>
        <p className="broadsheet-search-hint">Stories and dictionary entries · Esc to close</p>
      </DialogHeader>
      <DialogBody className="broadsheet-search-body">
        {!enabled && <div className="broadsheet-search-idle">
          {recent.length > 0 && <section aria-labelledby="recent-searches">
            <h2 id="recent-searches" className="broadsheet-kicker">Recent searches</h2>
            <ul className="broadsheet-search-list">
              {recent.map(item => <li key={item}>
                <button type="button" onClick={() => setQuery(item)}>
                  <Clock weight="bold" aria-hidden />
                  <span>{item}</span>
                </button>
              </li>)}
            </ul>
          </section>}
          <section aria-labelledby="search-destinations">
            <h2 id="search-destinations" className="broadsheet-kicker">Jump to</h2>
            <div className="broadsheet-search-links">
              <Link to="/sessions" onClick={() => onOpenChange(false)}>Sessions</Link>
              <Link to="/terms" onClick={() => onOpenChange(false)}>The Lexicon</Link>
              <Link to="/inbox" onClick={() => onOpenChange(false)}>The Inbox</Link>
              <Link to="/review" onClick={() => onOpenChange(false)}>The Review Desk</Link>
            </div>
          </section>
        </div>}

        {enabled && <>
          <p className="broadsheet-search-status" role="status">{searching ? "Searching…" : `${sessionHits.length + termHits.length} ${sessionHits.length + termHits.length === 1 ? "result" : "results"} for “${value}”`}</p>
          {empty && <p className="broadsheet-search-empty">Nothing in the archive matches “{value}”. Try a source, a headline, or a single word.</p>}
          {sessionHits.length > 0 && <section aria-labelledby="story-results">
            <h2 id="story-results" className="broadsheet-kicker">Stories</h2>
            <ul className="broadsheet-search-list">
              {sessionHits.map(session => {
                const label = session.name || session.sourceTitle || "Untitled session";
                return <li key={session.id}>
                  <button type="button" onClick={() => go(`/sessions/${session.id}`)}>
                    <span className="broadsheet-search-hit">
                      <strong>{label}</strong>
                      <span>{[session.sourceType, session.sourceTitle, session.sourceDetail].filter(Boolean).join(" · ") || "Your archive"}</span>
                    </span>
                    <span className="broadsheet-folio-mark" aria-hidden="true">A2</span>
                  </button>
                </li>;
              })}
            </ul>
          </section>}
          {termHits.length > 0 && <section aria-labelledby="dictionary-results">
            <h2 id="dictionary-results" className="broadsheet-kicker">Dictionary</h2>
            <ul className="broadsheet-search-list">
              {termHits.map(term => <li key={term.id}>
                <button type="button" onClick={() => go(`/terms/${term.id}`)}>
                  <span className="broadsheet-search-hit">
                    <strong>{term.canonicalForm}</strong>
                    <span>{term.partOfSpeech || "Entry"}</span>
                  </span>
                  <span className="broadsheet-folio-mark" aria-hidden="true">B2</span>
                </button>
              </li>)}
            </ul>
          </section>}
        </>}
      </DialogBody>
    </DialogContent>
  </Dialog>;
}
