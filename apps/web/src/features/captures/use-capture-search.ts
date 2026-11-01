import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";

export const CAPTURE_SEARCH_MIN_LENGTH = 2;
export const CAPTURE_SEARCH_MAX_LENGTH = 200;

const SEARCH_DEBOUNCE_MS = 250;

export type CaptureSearchState = {
  /** Raw value currently in the text field. */
  query: string;
  setQuery: (value: string) => void;
  /** Debounced value that is safe to send to the API; empty below the minimum length. */
  search: string;
  active: boolean;
  /** True while the field is ahead of the URL/query that is currently loaded. */
  busy: boolean;
  clear: () => void;
};

/** Keeps a capture text search in the URL as `?q=...`, debounced like the Sessions page. */
export function useCaptureSearch(): CaptureSearchState {
  const [params, setParams] = useSearchParams();
  const urlQuery = (params.get("q") ?? "").slice(0, CAPTURE_SEARCH_MAX_LENGTH);
  const [query, setQuery] = useState(urlQuery);
  const [debounced, setDebounced] = useState(urlQuery);

  useEffect(() => {
    setQuery(urlQuery);
    setDebounced(urlQuery);
  }, [urlQuery]);

  useEffect(() => {
    if (query === urlQuery) return;
    const timer = window.setTimeout(() => {
      const value = query.trim();
      setDebounced(value);
      setParams(current => {
        const next = new URLSearchParams(current);
        if (value) next.set("q", value);
        else next.delete("q");
        return next;
      }, { replace: true });
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [query, urlQuery, setParams]);

  const trimmed = debounced.trim();
  const active = trimmed.length >= CAPTURE_SEARCH_MIN_LENGTH;

  const clear = () => {
    setQuery("");
    setDebounced("");
    setParams(current => {
      const next = new URLSearchParams(current);
      next.delete("q");
      return next;
    }, { replace: true });
  };

  return { query, setQuery, search: active ? trimmed : "", active, busy: query.trim() !== debounced.trim(), clear };
}
