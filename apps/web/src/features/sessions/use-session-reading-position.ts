import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { getSessionTermPosition, saveSessionTermPosition, type SessionTermSort } from "./session-api";

/** Wait for scrolling to settle before saving the row at the top of the viewport. */
const SAVE_DEBOUNCE_MS = 400;
/** Let a restored scroll settle before scroll observation may write a new position. */
const RESTORE_SAVE_DELAY_MS = 350;
const HIGHLIGHT_MS = 2600;

function positionQueryKey(sessionId: string, sort: SessionTermSort) {
  return ["session-term-position", sessionId, sort] as const;
}

function rowElementId(encounterId: string) {
  return `session-term-${encounterId}`;
}

function clearTimer(ref: { current: number | null }) {
  if (ref.current !== null) {
    window.clearTimeout(ref.current);
    ref.current = null;
  }
}

function topVisibleEncounterId(): string | null {
  const rows = document.querySelectorAll<HTMLElement>("[data-session-term-id]");
  if (rows.length === 0) return null;
  // A reading line near the top of the viewport picks the row the reader is
  // looking at, without landing on a row that only has a sliver on screen.
  const line = Math.min(160, Math.max(1, window.innerHeight * 0.3));
  for (const row of rows) {
    if (row.getBoundingClientRect().bottom > line) {
      return row.dataset.sessionTermId ?? null;
    }
  }
  return null;
}

type UseSessionReadingPositionInput = {
  sessionId: string;
  sort: SessionTermSort;
  /** True once the active sort is resolved and the list may fetch a position. */
  ready: boolean;
  searching: boolean;
  /** True once the Session terms list has loaded at least one page. */
  termsReady: boolean;
  entries: ReadonlyArray<{ id: string }>;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  isFetchNextPageError: boolean;
  fetchNextPage: () => Promise<unknown>;
};

/**
 * Restores and saves the reader's place in the Session terms list on the
 * server. The saved marker is an encounter id rather than a scroll offset, so
 * it survives new terms arriving above it and different viewport sizes.
 */
export function useSessionReadingPosition({
  sessionId,
  sort,
  ready,
  searching,
  termsReady,
  entries,
  hasNextPage,
  isFetchingNextPage,
  isFetchNextPageError,
  fetchNextPage,
}: UseSessionReadingPositionInput) {
  const queryClient = useQueryClient();
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const handledKey = useRef<string | null>(null);
  const restoring = useRef<{ key: string; targetId: string } | null>(null);
  const savingEnabled = useRef(false);
  const lastQueuedId = useRef<string | null>(null);
  const scrollTimer = useRef<number | null>(null);
  const armTimer = useRef<number | null>(null);
  const highlightTimer = useRef<number | null>(null);

  const positionQuery = useQuery({
    queryKey: positionQueryKey(sessionId, sort),
    queryFn: ({ signal }) => getSessionTermPosition(sessionId, sort, signal),
    enabled: Boolean(sessionId) && ready && !searching,
    retry: false,
  });

  const saveMutation = useMutation({
    mutationFn: (input: { sessionId: string; sort: SessionTermSort; encounterId: string }) =>
      saveSessionTermPosition(input.sessionId, { sort: input.sort, encounterId: input.encounterId }),
    onSuccess: (data, variables) => {
      queryClient.setQueryData(positionQueryKey(variables.sessionId, variables.sort), data);
    },
    onError: (_error, variables) => {
      // Allow the same row to be saved again on the next scroll.
      if (lastQueuedId.current === variables.encounterId) lastQueuedId.current = null;
    },
  });
  const mutateRef = useRef(saveMutation.mutate);
  useEffect(() => {
    mutateRef.current = saveMutation.mutate;
  });

  const armSaving = useCallback((delay: number) => {
    clearTimer(armTimer);
    armTimer.current = window.setTimeout(() => {
      armTimer.current = null;
      savingEnabled.current = true;
    }, delay);
  }, []);

  const completeRestore = useCallback((targetId: string) => {
    setHighlightId(targetId);
    requestAnimationFrame(() => {
      document.getElementById(rowElementId(targetId))?.scrollIntoView({ block: "start", behavior: "instant" as ScrollBehavior });
    });
    clearTimer(highlightTimer);
    highlightTimer.current = window.setTimeout(() => {
      highlightTimer.current = null;
      setHighlightId(null);
    }, HIGHLIGHT_MS);
    armSaving(RESTORE_SAVE_DELAY_MS);
  }, [armSaving]);

  // Changing session or sort starts a fresh restore for that list.
  useEffect(() => {
    handledKey.current = null;
    restoring.current = null;
    savingEnabled.current = false;
    lastQueuedId.current = null;
    clearTimer(scrollTimer);
    clearTimer(armTimer);
    clearTimer(highlightTimer);
    setHighlightId(null);
  }, [sessionId, sort]);

  // Searching filters and reorders the list, so neither restoring nor saving
  // may touch the unfiltered reading position. Clearing the search restores
  // the reader's saved place and re-enables saving.
  useEffect(() => {
    if (!searching) {
      handledKey.current = null;
      return;
    }
    restoring.current = null;
    savingEnabled.current = false;
    clearTimer(scrollTimer);
    clearTimer(armTimer);
  }, [searching]);

  useEffect(() => () => {
    clearTimer(scrollTimer);
    clearTimer(armTimer);
    clearTimer(highlightTimer);
  }, []);

  useEffect(() => {
    if (!ready || searching || !termsReady) return;
    if (!positionQuery.isSuccess && !positionQuery.isError) return;
    // Wait for a fresh server read before choosing where to land; a cached
    // position from another tab or device should not win.
    if (positionQuery.isFetching) return;
    const key = `${sessionId}:${sort}`;
    if (handledKey.current === key) return;

    const targetId = positionQuery.isSuccess ? positionQuery.data?.position?.encounterId ?? null : null;
    if (!targetId) {
      handledKey.current = key;
      restoring.current = null;
      lastQueuedId.current = null;
      armSaving(RESTORE_SAVE_DELAY_MS);
      return;
    }

    lastQueuedId.current = targetId;
    if (entries.some(entry => entry.id === targetId)) {
      handledKey.current = key;
      restoring.current = null;
      completeRestore(targetId);
      return;
    }

    if (!hasNextPage || isFetchNextPageError) {
      // The marker no longer exists in the list (or loading failed): leave the
      // reader at the top. The next scroll replaces the stale marker.
      handledKey.current = key;
      restoring.current = null;
      armSaving(RESTORE_SAVE_DELAY_MS);
      return;
    }

    restoring.current = { key, targetId };
    if (isFetchingNextPage) return;
    void fetchNextPage();
  }, [
    ready,
    searching,
    termsReady,
    positionQuery.isSuccess,
    positionQuery.isError,
    positionQuery.isFetching,
    positionQuery.data,
    entries,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    fetchNextPage,
    sessionId,
    sort,
    armSaving,
    completeRestore,
  ]);

  useEffect(() => {
    if (!ready || searching || !termsReady) return;
    const handleScroll = () => {
      if (!savingEnabled.current || restoring.current) return;
      clearTimer(scrollTimer);
      scrollTimer.current = window.setTimeout(() => {
        scrollTimer.current = null;
        if (!savingEnabled.current || restoring.current) return;
        const encounterId = topVisibleEncounterId();
        if (!encounterId || encounterId === lastQueuedId.current) return;
        lastQueuedId.current = encounterId;
        mutateRef.current({ sessionId, sort, encounterId });
      }, SAVE_DEBOUNCE_MS);
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, [ready, searching, termsReady, sessionId, sort]);

  return { highlightId };
}
