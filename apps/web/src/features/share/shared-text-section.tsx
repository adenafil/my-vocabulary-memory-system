import { RotateCw, Check, Copy, TextAlignStart, Trash, TriangleExclamationPoint } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { IconSticker } from "@/components/ui/sticker";
import { createTextCapture, deleteCapture } from "@/features/captures/capture-api";
import { isNetworkError, useOnlineStatus } from "@/features/pwa/use-online-status";
import { buildSharedTextInput, claimPendingSharedTextForUpload, clearPendingSharedTextDiscard, isPendingSharedTextDiscardRequested, listPendingSharedTexts, releasePendingSharedTextUploadClaim, removePendingSharedTextForUpload, removePendingSharedTextIfIdle, renewPendingSharedTextUploadClaim, setPendingSharedTextStatus, validateSharedTextInput, type PendingSharedText } from "@/features/share/share-text-store";

type TextShareStatus = "waiting" | "saving" | "saved" | "duplicate" | "failed";

type TextShareItem = {
  id: string;
  textContent: string;
  sourceType: string | null;
  sourceTitle: string | null;
  sourceUrl: string | null;
  receivedAt: string;
  status: TextShareStatus;
  invalid: boolean;
  message?: string | undefined;
  captureId?: string | undefined;
};

function toTextShareItem(entry: PendingSharedText): TextShareItem {
  const invalidMessage = validateSharedTextInput({
    textContent: entry.textContent,
    sourceType: entry.sourceType,
    sourceTitle: entry.sourceTitle,
    sourceUrl: entry.sourceUrl,
  });
  if (invalidMessage || !entry.textContent.trim()) {
    return {
      id: entry.id,
      textContent: entry.textContent,
      sourceType: entry.sourceType,
      sourceTitle: entry.sourceTitle,
      sourceUrl: entry.sourceUrl,
      receivedAt: entry.receivedAt,
      status: "failed",
      invalid: true,
      message: invalidMessage ?? "Shared text is empty.",
    };
  }
  if (entry.status === "failed") {
    return {
      id: entry.id,
      textContent: entry.textContent,
      sourceType: entry.sourceType,
      sourceTitle: entry.sourceTitle,
      sourceUrl: entry.sourceUrl,
      receivedAt: entry.receivedAt,
      status: "failed",
      invalid: false,
      ...(entry.lastError ? { message: entry.lastError } : {}),
    };
  }
  return {
    id: entry.id,
    textContent: entry.textContent,
    sourceType: entry.sourceType,
    sourceTitle: entry.sourceTitle,
    sourceUrl: entry.sourceUrl,
    receivedAt: entry.receivedAt,
    status: "waiting",
    invalid: false,
  };
}

async function withTextLock<T>(fn: () => Promise<T>): Promise<T> {
  const locks = (navigator as Navigator & { locks?: { request: (name: string, fn: () => Promise<T>) => Promise<T> } }).locks;
  if (locks) return locks.request("wordkeep-share-text", fn);
  return fn();
}

function preview(text: string, limit = 280): string {
  const singleLine = text.replace(/\s+/g, " ").trim();
  return singleLine.length > limit ? `${singleLine.slice(0, limit)}…` : singleLine;
}

export function SharedTextSection({ onCountChange }: { onCountChange?: (count: number | null) => void }) {
  const [items, setItems] = useState<TextShareItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDiscardId, setConfirmDiscardId] = useState<string | null>(null);
  const [discardingId, setDiscardingId] = useState<string | null>(null);
  const [copyId, setCopyId] = useState<string | null>(null);
  const savingRef = useRef(false);
  const autoSavedRef = useRef(false);
  const itemsRef = useRef<TextShareItem[]>([]);
  itemsRef.current = items;
  const queryClient = useQueryClient();
  const online = useOnlineStatus();

  useEffect(() => {
    onCountChange?.(loaded ? items.length : null);
  }, [loaded, items.length, onCountChange]);

  const invalidate = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ["captures"] });
    await queryClient.invalidateQueries({ queryKey: ["capture-counts"] });
    await queryClient.invalidateQueries({ queryKey: ["stats-activity"] });
  }, [queryClient]);

  const failMessage = useCallback((error: unknown, fallback: string) => {
    if (!online || isNetworkError(error)) return "Offline — text stays on this device. Try again when reconnected.";
    return error instanceof Error ? error.message : fallback;
  }, [online]);

  const saveOne = useCallback(async (target: TextShareItem) => {
    // Atomic cross-tab claim: the existence check and the saving mark are one
    // IndexedDB transaction, and discard uses a transaction that refuses to
    // delete a claimed row. A discard that deleted first surfaces as "missing"
    // (drop the stale row); a claim by another tab surfaces as "busy" (skip —
    // that tab owns the save).
    let claimed: Awaited<ReturnType<typeof claimPendingSharedTextForUpload>>;
    try {
      claimed = await claimPendingSharedTextForUpload(target.id);
    } catch {
      // Storage unreadable: fail closed. Saving the cached text now could send
      // text another tab already discarded. Leave the row retryable until
      // storage can confirm the entry is still there.
      const message = "Could not confirm this text is still saved on this device. Nothing was uploaded — try again.";
      setItems(current => current.map(item => item.id === target.id ? { ...item, status: "failed", message } : item));
      try {
        await setPendingSharedTextStatus(target.id, "failed", message);
      } catch {
        // The in-memory message already explains the retry.
      }
      return;
    }
    if (claimed.status === "missing") {
      setItems(current => current.filter(entry => entry.id !== target.id));
      return;
    }
    if (claimed.status === "busy") {
      // Another tab owns this text's save; its idempotency key makes a
      // concurrent duplicate harmless, so skip and let that pass resolve it.
      return;
    }
    const fresh = claimed.entry;
    const claimId = claimed.claimId;
    // Defense in depth for rows stashed by an older service worker: recover a
    // URL that Android placed inside the text so the saved body stays clean.
    const payload = buildSharedTextInput({ title: fresh.sourceTitle, text: fresh.textContent, url: fresh.sourceUrl });
    setItems(current => current.map(entry => entry.id === target.id
      ? {
        ...entry,
        textContent: payload?.textContent ?? entry.textContent,
        sourceTitle: payload?.sourceTitle ?? entry.sourceTitle,
        sourceUrl: payload?.sourceUrl ?? entry.sourceUrl,
        status: "saving",
        message: undefined,
      }
      : entry));
    // Claims are leases so a crashed tab is eventually recoverable. Renew
    // while this request is live; the unique claim id prevents a delayed
    // heartbeat/release from modifying a newer owner's lease.
    const heartbeat = window.setInterval(() => {
      void renewPendingSharedTextUploadClaim(target.id, claimId).catch(() => false);
    }, 60_000);
    try {
      const result = await createTextCapture({
        textContent: payload?.textContent ?? fresh.textContent,
        sourceType: fresh.sourceType,
        sourceTitle: payload?.sourceTitle ?? fresh.sourceTitle,
        sourceUrl: payload?.sourceUrl ?? fresh.sourceUrl,
        clientRequestId: fresh.id,
      });
      try {
        const removed = await removePendingSharedTextForUpload(target.id, claimId);
        if (!removed && await isPendingSharedTextDiscardRequested(target.id)) {
          // A confirmed discard expired this claim while the tab was
          // suspended. Only the explicit tombstone authorizes compensation:
          // a missing row alone may mean another tab completed a retry and
          // must not cause deletion of its shared capture. Duplicates point at
          // a pre-existing capture, which must never be deleted.
          if (!result.duplicate) {
            try {
              await deleteCapture(result.capture.id);
            } catch {
              setItems(current => current.map(item => item.id === target.id
                ? { ...item, status: "saved", message: "The text was discarded here, but a late save could not be removed from the server. Open it to delete it manually.", captureId: result.capture.id }
                : item));
              return;
            }
          }
          try {
            await clearPendingSharedTextDiscard(target.id);
          } catch {
            // The row is already gone from view; the tombstone stays until the
            // next successful compensation clears it.
          }
          setItems(current => current.filter(entry => entry.id !== target.id));
          return;
        }
      } catch {
        // The server confirmed the save but the local delete failed: clear our
        // claim so a retry or discard is not blocked forever. A reload replays
        // the save as an idempotent duplicate and clears the row.
        try {
          await releasePendingSharedTextUploadClaim(target.id, claimId);
        } catch {
          // The message below already explains the reload may repeat the row.
        }
        setItems(current => current.map(item => item.id === target.id
          ? { ...item, status: result.duplicate ? "duplicate" : "saved", message: "Saved on the server, but the local copy could not be cleared. Reloading may show it again.", captureId: result.capture.id }
          : item));
        return;
      }
      // Idempotency: a retry that lost its response returns the same capture
      // with duplicate:true. Either way the local copy is confirmed.
      setItems(current => current.map(item => item.id === target.id
        ? {
          ...item,
          status: result.duplicate ? "duplicate" : "saved",
          message: result.duplicate ? "Already saved — showing the original instead of a copy." : undefined,
          captureId: result.capture.id,
        }
        : item));
      try {
        await invalidate();
      } catch {
        // Saves already confirmed; a stale inbox count is harmless.
      }
    } catch (error) {
      const message = failMessage(error, "Could not save this text.");
      setItems(current => current.map(item => item.id === target.id ? { ...item, status: "failed", message } : item));
      try {
        // Release the claim first so the status write persists saving:false; a
        // discard landing between the two deletes the row and the status write
        // safely no-ops.
        await releasePendingSharedTextUploadClaim(target.id, claimId);
        await setPendingSharedTextStatus(target.id, "failed", message);
      } catch {
        // The in-memory message already explains the retry.
      }
    } finally {
      window.clearInterval(heartbeat);
    }
  }, [failMessage, invalidate]);

  const saveAll = useCallback(async (options?: { includeFailed?: boolean }) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setLoadError(null);
    try {
      await withTextLock(async () => {
        let fresh: PendingSharedText[];
        try {
          fresh = await listPendingSharedTexts();
        } catch {
          setLoadError("Could not read the saved text on this device. It is still stored — try again.");
          return;
        }
        const queue = fresh.map(toTextShareItem);
        const freshIds = new Set(queue.map(item => item.id));
        // Keep confirmed rows for display after their IndexedDB rows were deleted.
        const confirmed = itemsRef.current.filter(item => !freshIds.has(item.id) && (item.status === "saved" || item.status === "duplicate"));
        const reconciled = [...queue.filter(item => item.status !== "saved" && item.status !== "duplicate"), ...confirmed]
          .sort((a, b) => (a.receivedAt < b.receivedAt ? -1 : a.receivedAt > b.receivedAt ? 1 : a.id.localeCompare(b.id)));
        setItems(reconciled);
        // Explicit retries include stored failures; the automatic pass only
        // saves `waiting` rows so a previous failure needs an explicit retry.
        const includeFailed = options?.includeFailed === true;
        const saveable = reconciled.filter(item => !item.invalid && (item.status === "waiting" || (includeFailed && item.status === "failed")));
        for (const item of saveable) {
          await saveOne({ ...item, status: item.status });
        }
      });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [saveOne]);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const pending = await listPendingSharedTexts();
      const mapped = pending.map(toTextShareItem).sort((a, b) => (a.receivedAt < b.receivedAt ? -1 : a.receivedAt > b.receivedAt ? 1 : a.id.localeCompare(b.id)));
      setItems(mapped);
      setLoaded(true);
      const autoSaveable = mapped.filter(item => item.status === "waiting" && !item.invalid);
      if (!autoSavedRef.current && autoSaveable.length > 0) {
        autoSavedRef.current = true;
        void saveAll();
      }
    } catch {
      setLoaded(true);
      setLoadError("Could not read the saved text on this device. It is still stored — try again.");
    }
  }, [saveAll]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const pending = await listPendingSharedTexts();
        if (cancelled) return;
        const mapped = pending.map(toTextShareItem).sort((a, b) => (a.receivedAt < b.receivedAt ? -1 : a.receivedAt > b.receivedAt ? 1 : a.id.localeCompare(b.id)));
        setItems(mapped);
        setLoaded(true);
        const autoSaveable = mapped.filter(item => item.status === "waiting" && !item.invalid);
        if (!autoSavedRef.current && autoSaveable.length > 0) {
          autoSavedRef.current = true;
          void saveAll();
        }
      } catch {
        if (!cancelled) {
          setLoaded(true);
          setLoadError("Could not read the saved text on this device. It is still stored — try again.");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [saveAll]);

  const retryItem = useCallback(async (target: TextShareItem) => {
    if (target.invalid || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      await withTextLock(async () => {
        await saveOne(target);
      });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [saveOne]);

  const discardItem = useCallback(async (target: TextShareItem) => {
    if (savingRef.current || discardingId) return;
    if (confirmDiscardId !== target.id) {
      setConfirmDiscardId(target.id);
      return;
    }
    setDiscardingId(target.id);
    try {
      await withTextLock(async () => {
        // Atomic delete-if-idle: the row is removed only when no tab holds a
        // save claim for it, in a single transaction.
        let outcome: Awaited<ReturnType<typeof removePendingSharedTextIfIdle>>;
        try {
          outcome = await removePendingSharedTextIfIdle(target.id);
        } catch {
          throw new Error("share-discard-unavailable");
        }
        if (outcome === "deleted") {
          setItems(current => current.filter(item => item.id !== target.id));
          setConfirmDiscardId(null);
          return;
        }
        // Missing (saved elsewhere) or blocked (saving in another tab):
        // refresh so the user sees the true state instead of a stale row.
        try {
          const fresh = await listPendingSharedTexts();
          const queue = fresh.map(toTextShareItem).sort((a, b) => (a.receivedAt < b.receivedAt ? -1 : a.receivedAt > b.receivedAt ? 1 : a.id.localeCompare(b.id)));
          const freshIds = new Set(queue.map(item => item.id));
          const confirmed = itemsRef.current.filter(item => !freshIds.has(item.id) && (item.status === "saved" || item.status === "duplicate"));
          setItems([...queue, ...confirmed].toSorted((a, b) => (a.receivedAt < b.receivedAt ? -1 : a.receivedAt > b.receivedAt ? 1 : a.id.localeCompare(b.id))));
        } catch {
          // Keep the stale row; the message below still explains the retry.
        }
        if (outcome === "uploading") {
          setConfirmDiscardId(null);
          setLoadError(`Could not discard the shared text because a save is active. If another tab is still saving, wait for it to finish, then delete it from the inbox if needed. If that tab stopped responding, wait for the claim to expire and confirm discard again.`);
        } else {
          setConfirmDiscardId(null);
        }
      });
    } catch {
      // Keep the row: the text is still on this device and stays retryable.
      setLoadError(`Could not discard the shared text — it is still saved on this device. Try again.`);
    } finally {
      setDiscardingId(null);
    }
  }, [confirmDiscardId, discardingId]);

  const copyItem = useCallback(async (target: TextShareItem) => {
    try {
      await navigator.clipboard.writeText(target.textContent);
      setCopyId(target.id);
      window.setTimeout(() => setCopyId(current => (current === target.id ? null : current)), 2000);
    } catch {
      setLoadError("Could not copy to the clipboard. Select the text manually.");
    }
  }, []);

  if (!loaded) {
    return <p className="mt-8 font-mono text-xs font-bold uppercase tracking-wider text-muted-foreground">Checking for shared text…</p>;
  }

  if (loadError && items.length === 0) {
    return (
      <section className="mt-8 rounded-2xl border-2 border-ink bg-card p-8 text-center shadow-hard">
        <IconSticker tone="pink" size="lg" className="mx-auto"><TriangleExclamationPoint size={30} strokeWidth={2.25} /></IconSticker>
        <h2 className="mt-4 text-2xl font-black">Could not read saved text.</h2>
        <p className="mt-2 text-muted-foreground">{loadError}</p>
        <Button className="mt-6" onClick={() => void load()}>Try again</Button>
      </section>
    );
  }

  if (items.length === 0) return null;

  const saved = items.filter(item => item.status === "saved").length;
  const duplicates = items.filter(item => item.status === "duplicate").length;
  const failed = items.filter(item => item.status === "failed").length;
  const retryableFailed = items.filter(item => item.status === "failed" && !item.invalid).length;
  const waiting = items.filter(item => item.status === "waiting" || item.status === "saving").length;

  return (
    <section aria-label="Shared text and links" className="mt-8 overflow-hidden rounded-2xl border-2 border-ink bg-card shadow-hard">
      <div className="border-b-2 border-ink p-4">
        <p className="text-sm font-bold">Shared text & links ({items.length})</p>
        <p className="mt-1 text-sm text-muted-foreground">Text from the share sheet is saved to your inbox automatically. It stays on this device until Wordkeep confirms each save.</p>
        {waiting > 0 && !saving && (
          <Button className="mt-3" disabled={saving} onClick={() => void saveAll()}>Save {waiting} to inbox</Button>
        )}
        {saving && <p className="mt-3 font-mono text-xs font-bold uppercase tracking-wider text-muted-foreground">Saving…</p>}
        {retryableFailed > 0 && !saving && (
          <Button variant="secondary" className="mt-3" onClick={() => void saveAll({ includeFailed: true })}>Retry {retryableFailed} failed</Button>
        )}
      </div>
      {loadError && <div className="border-b-2 border-ink p-4"><Alert>{loadError}</Alert></div>}
      <div className="divide-y-2 divide-ink">
        {items.map(item => {
          const armed = confirmDiscardId === item.id;
          const discarding = discardingId === item.id;
          return (
            <div key={item.id} className="flex items-start gap-3 p-4">
              <IconSticker tone="cyan" size="sm" className="mt-0.5"><TextAlignStart size={16} strokeWidth={2.25} /></IconSticker>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold leading-relaxed">{preview(item.textContent)}</p>
                {item.sourceTitle && <p className="mt-1 truncate text-xs text-muted-foreground">Source: {item.sourceTitle}</p>}
                {item.sourceUrl && (
                  <p className="mt-1 truncate font-mono text-[0.6875rem] text-muted-foreground">
                    <a href={item.sourceUrl} target="_blank" rel="noreferrer" className="underline underline-offset-2">{item.sourceUrl}</a>
                  </p>
                )}
                <p className={`mt-1 truncate font-mono text-[0.6875rem] uppercase tracking-wider ${item.status === "failed" ? "text-destructive" : "text-muted-foreground"}`}>
                  {item.message ?? item.status}
                </p>
                {item.status === "failed" && item.invalid && (
                  <p className="mt-2 text-xs text-muted-foreground">Copy the text above, then discard it here and use Add text in the inbox for manual control.</p>
                )}
              </div>
              <span className="flex shrink-0 items-center gap-1">
                {item.status === "saving" && <IconSticker tone="yellow" size="sm"><RotateCw className="animate-spin" size={14} strokeWidth={2.25} /></IconSticker>}
                {item.status === "saved" && (
                  <>
                    {item.captureId && <Button asChild variant="ghost" size="sm"><Link to={`/captures/${item.captureId}`}>Open</Link></Button>}
                    <IconSticker tone="lime" size="sm"><Check size={14} strokeWidth={2.25} /></IconSticker>
                  </>
                )}
                {item.status === "duplicate" && (
                  <>
                    {item.captureId && <Button asChild variant="ghost" size="sm"><Link to={`/captures/${item.captureId}`}>Original</Link></Button>}
                    <IconSticker tone="ivory" size="sm"><Copy size={14} strokeWidth={2.25} /></IconSticker>
                  </>
                )}
                {item.status === "failed" && !item.invalid && (
                  <Button variant="ghost" size="icon" disabled={saving} onClick={() => void retryItem(item)} aria-label="Retry saving shared text">
                    <RotateCw />
                  </Button>
                )}
                <Button variant="ghost" size="icon" onClick={() => void copyItem(item)} aria-label="Copy shared text" title="Copy text">
                  {copyId === item.id ? <IconSticker tone="lime" size="sm"><Check size={14} strokeWidth={2.25} /></IconSticker> : <Copy />}
                </Button>
                {item.status !== "saving" && item.status !== "saved" && item.status !== "duplicate" && (
                  armed
                    ? <Button variant="destructive" size="sm" disabled={discarding} onClick={() => void discardItem(item)} aria-label="Confirm discard shared text">{discarding ? "Discarding…" : "Confirm discard"}</Button>
                    : <Button variant="ghost" size="icon" disabled={saving || discarding} onClick={() => void discardItem(item)} aria-label="Discard shared text" title="Discard this text from this device"><Trash /></Button>
                )}
                {(item.status === "saved" || item.status === "duplicate" || item.status === "failed") && item.message?.includes("local copy could not be cleared") && (
                  <IconSticker tone="pink" size="sm"><TriangleExclamationPoint size={14} strokeWidth={2.25} /></IconSticker>
                )}
              </span>
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t-2 border-ink p-4 font-mono text-[0.6875rem] font-bold uppercase tracking-wider">
        <span>{items.length} texts · {saved} saved{duplicates > 0 && ` · ${duplicates} duplicate`} · {failed} failed</span>
        <Button asChild variant="ghost" size="sm"><Link to="/inbox">Open inbox</Link></Button>
      </div>
    </section>
  );
}
