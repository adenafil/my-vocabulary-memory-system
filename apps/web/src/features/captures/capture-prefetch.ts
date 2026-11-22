import { QueryClientContext, type QueryClient } from "@tanstack/react-query";
import { useCallback, useContext, useEffect, useMemo, useRef } from "react";
import type { Capture } from "@/types/api";
import { getCapture } from "./capture-api";

/**
 * Detail responses are worth keeping across a short browsing session, but the
 * image URLs inside them are presigned for 15 minutes. Three minutes leaves a
 * wide safety margin while still avoiding a refetch on every next/previous tap.
 */
export const CAPTURE_DETAIL_STALE_TIME = 3 * 60_000;

/** A list-image URL is only reused while its presign is comfortably valid. */
export const LIST_IMAGE_URL_REUSE_MS = 10 * 60_000;

export function captureDetailQueryKey(captureId: string) {
  return ["capture", captureId] as const;
}

/**
 * Presigned URLs for the same display object differ only in their signature.
 * Comparing pathnames lets the page keep an already-decoded URL instead of
 * making the browser download the same image again when detail data lands.
 */
export function captureImageObjectPath(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url, "http://localhost").pathname;
  } catch {
    return null;
  }
}

/**
 * The list item was rendered in the grid already, so its image URL is usually
 * warm in the browser cache. Use that URL for the detail stage when it points
 * at the same object and the URL is still young enough for the presign to be
 * valid; otherwise let the fresh detail response win.
 */
export function preferCaptureImageUrl(
  detail: Capture,
  listItem: Capture | undefined,
  listImageSeenAt: number,
  now = Date.now(),
): Capture {
  if (!listItem?.imageUrl || !detail.imageUrl) return detail;
  if (listImageSeenAt > 0 && now - listImageSeenAt > LIST_IMAGE_URL_REUSE_MS) return detail;
  if (captureImageObjectPath(listItem.imageUrl) !== captureImageObjectPath(detail.imageUrl)) return detail;
  return detail.imageUrl === listItem.imageUrl ? detail : { ...detail, imageUrl: listItem.imageUrl };
}

/**
 * Records when each listed image URL first appeared. The infinite query's
 * `dataUpdatedAt` advances whenever another page is appended, but the presigned
 * URLs on earlier pages keep their original signatures, so URL age has to be
 * tracked per URL instead of per query.
 */
export function useListImageSeenAt(items: Array<Pick<Capture, "imageUrl">>, dataUpdatedAt: number): ReadonlyMap<string, number> {
  const seenAt = useRef(new Map<string, number>());
  useEffect(() => {
    // `items` can come from React Query's cache. Use the list response time
    // instead of the time this component first observes it, or an old
    // presigned URL would be mistaken for a fresh one after navigation.
    const observedAt = dataUpdatedAt || Date.now();
    const live = new Set<string>();
    for (const item of items) {
      if (!item.imageUrl) continue;
      live.add(item.imageUrl);
      if (!seenAt.current.has(item.imageUrl)) seenAt.current.set(item.imageUrl, observedAt);
    }
    for (const url of seenAt.current.keys()) {
      if (!live.has(url)) seenAt.current.delete(url);
    }
  }, [items]);
  return seenAt.current;
}

/** Preloads an image without blocking navigation on a failed request. */
export function preloadCaptureImage(url: string | null | undefined): Promise<void> {
  if (!url || typeof window === "undefined" || typeof Image === "undefined") return Promise.resolve();
  return new Promise(resolve => {
    const image = new Image();
    image.decoding = "async";
    image.fetchPriority = "low";
    image.onload = () => { void image.decode().catch(() => undefined).finally(resolve); };
    image.onerror = () => resolve();
    image.src = url;
  });
}

/**
 * Warms a neighboring capture's detail query. Failures stay in React Query's
 * normal error path so an explicit open can retry instead of breaking here.
 */
export async function prefetchCaptureDetail(queryClient: QueryClient, captureId: string): Promise<Capture | null> {
  try {
    const data = await queryClient.fetchQuery<{ capture: Capture }>({
      queryKey: captureDetailQueryKey(captureId),
      queryFn: () => getCapture(captureId),
      staleTime: CAPTURE_DETAIL_STALE_TIME,
    });
    return data?.capture ?? null;
  } catch {
    return null;
  }
}

type CaptureIntentPrefetchOptions = {
  /** Selection taps are curation, not navigation, so they skip prefetching. */
  enabled?: boolean | undefined;
  /** Wait out a pointer crossing a grid before spending a request. */
  delayMs?: number | undefined;
};

/**
 * The closest thing this grid has to `next/link` prefetch: hovering, focusing,
 * or touching a card warms its detail response and image. It deliberately
 * fetches at most once per card, and becomes a no-op without a QueryClient
 * provider (standalone tiles in tests).
 */
export function useCaptureIntentPrefetch(
  capture: Pick<Capture, "id" | "imageUrl">,
  options: CaptureIntentPrefetchOptions = {},
) {
  const queryClient = useContext(QueryClientContext);
  const enabled = options.enabled ?? true;
  const delayMs = options.delayMs ?? 120;
  const timerRef = useRef<number | null>(null);
  const prefetchedRef = useRef(false);
  const captureIdRef = useRef(capture.id);

  if (captureIdRef.current !== capture.id) {
    captureIdRef.current = capture.id;
    prefetchedRef.current = false;
  }

  const cancel = useCallback(() => {
    if (timerRef.current === null) return;
    window.clearTimeout(timerRef.current);
    timerRef.current = null;
  }, []);

  const prefetchNow = useCallback(() => {
    if (!enabled || !queryClient || prefetchedRef.current) return;
    prefetchedRef.current = true;
    void preloadCaptureImage(capture.imageUrl);
    void prefetchCaptureDetail(queryClient, capture.id);
  }, [enabled, queryClient, capture.id, capture.imageUrl]);

  const schedule = useCallback(() => {
    if (!enabled || !queryClient || prefetchedRef.current) return;
    cancel();
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      prefetchNow();
    }, delayMs);
  }, [enabled, queryClient, cancel, prefetchNow, delayMs]);

  const now = useCallback(() => {
    cancel();
    prefetchNow();
  }, [cancel, prefetchNow]);

  useEffect(() => () => cancel(), [cancel]);

  return useMemo(() => ({ schedule, now, cancel }), [schedule, now, cancel]);
}
