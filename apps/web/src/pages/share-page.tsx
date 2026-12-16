import { RotateCw, ArrowDown, ArrowUp, Check, Copy, FileImage, Play, Scissors, Trash, Inbox, TriangleExclamationPoint } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { IconSticker } from "@/components/ui/sticker";
import { deleteCapture, uploadCapture } from "@/features/captures/capture-api";
import { OfflineBanner } from "@/features/pwa/offline-banner";
import { isNetworkError, useOnlineStatus } from "@/features/pwa/use-online-status";
import { createUploadBatch } from "@/features/sessions/session-api";
import { SharedTextSection } from "@/features/share/shared-text-section";
import { usePageTitle } from "@/lib/use-page-title";
import { claimPendingShareBatchId, claimPendingShareBatchIds, claimPendingShareForUpload, clearPendingShareDiscard, isPendingShareDiscardRequested, isReviewedShareOrderUnchanged, listPendingShares, releasePendingShareUploadClaim, removePendingShareForUpload, removePendingShareIfIdle, reorderPendingShareGroupIfUnchanged, renewPendingShareUploadClaim, resolvePositionSlots, setPendingShareStatus, splitPendingShareGroup, type PendingShare, type ReviewedShareOrderEntry } from "@/features/share/share-store";

type ShareStatus = "waiting" | "uploading" | "saved" | "duplicate" | "failed";
type ShareItem = {
  id: string;
  groupId: string;
  receivedAt: string;
  position: number;
  expectedCount: number;
  batchId: string | null;
  file: File;
  status: ShareStatus;
  invalid: boolean;
  message?: string | undefined;
  captureId?: string | undefined;
};

const validTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const maximumSize = 20 * 1024 * 1024;

function validateFile(file: File): string | null {
  if (!validTypes.has(file.type)) return "Use a JPEG, PNG, or WebP image.";
  if (file.size > maximumSize) return "File exceeds the 20 MiB limit.";
  return null;
}

function toShareItem(entry: PendingShare): ShareItem {
  const file = entry.blob instanceof File ? entry.blob : new File([entry.blob], entry.name || "shared-image", { type: entry.type });
  const invalidMessage = validateFile(file);
  if (invalidMessage) {
    return { id: entry.id, groupId: entry.groupId, receivedAt: entry.receivedAt, position: entry.position, expectedCount: entry.expectedCount, batchId: entry.batchId, file, status: "failed", invalid: true, message: invalidMessage };
  }
  // Preserve a stored failure so opening /share never auto-retries it: the
  // single-file fast path only auto-starts `waiting` rows, and a failed row
  // needs an explicit Start/Retry.
  if (entry.status === "failed") {
    return {
      id: entry.id,
      groupId: entry.groupId,
      receivedAt: entry.receivedAt,
      position: entry.position,
      expectedCount: entry.expectedCount,
      batchId: entry.batchId,
      file,
      status: "failed",
      invalid: false,
      ...(entry.lastError ? { message: entry.lastError } : {}),
    };
  }
  return {
    id: entry.id,
    groupId: entry.groupId,
    receivedAt: entry.receivedAt,
    position: entry.position,
    expectedCount: entry.expectedCount,
    batchId: entry.batchId,
    file,
    status: "waiting",
    invalid: false,
  };
}

function sortItems(items: ShareItem[]): ShareItem[] {
  const firstReceiptByGroup = new Map<string, string>();
  const inputGroupOrder = new Map<string, number>();
  const splitGroupOrder = new Map<string, { root: string; path: number[] }>();
  for (const item of items) {
    if (!inputGroupOrder.has(item.groupId)) inputGroupOrder.set(item.groupId, inputGroupOrder.size);
    const firstReceipt = firstReceiptByGroup.get(item.groupId);
    if (firstReceipt === undefined || item.receivedAt < firstReceipt) {
      firstReceiptByGroup.set(item.groupId, item.receivedAt);
    }
    // Split legacy stories persist their reviewed order in the `/1`, `/2`, …
    // suffix. Use that sequence when comparing the resulting groups rather
    // than falling back to receipt time or IndexedDB key order.
    if (item.groupId.startsWith("legacy:")) {
      const separator = item.groupId.indexOf("/");
      if (separator > 0) {
        const path = item.groupId.slice(separator + 1).split("/").map(Number);
        if (path.every(Number.isInteger)) splitGroupOrder.set(item.groupId, { root: item.groupId.slice(0, separator), path });
      }
    }
  }
  return items.toSorted((a, b) => {
    if (a.groupId === b.groupId) return a.position - b.position;
    // listPendingShares is receipt ordered. Service-worker group ids are
    // random UUIDs and must not define story order. Use one receipt key per
    // group so legacy groups cannot interleave with one another.
    const receiptA = firstReceiptByGroup.get(a.groupId) ?? "";
    const receiptB = firstReceiptByGroup.get(b.groupId) ?? "";
    const splitA = splitGroupOrder.get(a.groupId);
    const splitB = splitGroupOrder.get(b.groupId);
    if (splitA?.root === splitB?.root && splitA && splitB) {
      for (let index = 0; index < Math.min(splitA.path.length, splitB.path.length); index += 1) {
        const difference = splitA.path[index]! - splitB.path[index]!;
        if (difference !== 0) return difference;
      }
      if (splitA.path.length !== splitB.path.length) return splitA.path.length - splitB.path.length;
    }
    if (receiptA !== receiptB) return receiptA < receiptB ? -1 : 1;
    return (inputGroupOrder.get(a.groupId) ?? 0) - (inputGroupOrder.get(b.groupId) ?? 0);
  });
}

async function withShareLock<T>(fn: () => Promise<T>): Promise<T> {
  // Serializes upload passes across tabs where supported. Without Web Locks
  // every pass still re-reads IndexedDB first and server-side duplicate
  // detection makes a repeated upload harmless; exclusivity is not claimed.
  const locks = (navigator as Navigator & { locks?: { request: (name: string, fn: () => Promise<T>) => Promise<T> } }).locks;
  if (locks) return locks.request("wordkeep-share-upload", fn);
  return fn();
}

type PositionRepair = {
  working: ShareItem[];
  unrepairable: Map<string, ShareItem[]>;
  changed: Map<string, ShareItem[]>;
  repaired: boolean;
};

/**
 * Legacy rows predate positions: every row in such a group normalizes to the
 * same slot, so uploading as-is would send each file at one batch position and
 * collide on the server's unique (batch, position) pair. Persist distinct
 * positions and patch them into the returned list so callers show exactly what
 * storage holds. `unrepairable` holds groups whose order could not be made
 * durable; those must not upload. `changed` holds groups another tab modified
 * (or started uploading) while we read them; those must be refreshed from
 * storage, not overwritten or uploaded.
 *
 * The write is a single compare-and-swap transaction per group: the store
 * re-reads the group and skips the write when ids, positions, or batch ids
 * differ from the snapshot, so a load-time repair can never overwrite an
 * order another tab confirmed or started uploading. Invalid files are
 * included in the numbering because the store assigns positions to every
 * stored row in the group; excluding them here would display positions that
 * differ from what storage holds.
 */
async function repairPositions(working: ShareItem[]): Promise<PositionRepair> {
  let next = working;
  let repaired = false;
  const unrepairable = new Map<string, ShareItem[]>();
  const changed = new Map<string, ShareItem[]>();
  const groupsById = new Map<string, ShareItem[]>();
  for (const item of next) {
    if (item.status === "saved" || item.status === "duplicate") continue;
    const list = groupsById.get(item.groupId) ?? [];
    list.push(item);
    groupsById.set(item.groupId, list);
  }
  for (const [groupId, groupItems] of groupsById) {
    if (new Set(groupItems.map(item => item.position)).size === groupItems.length) continue;
    if (groupItems.some(item => item.batchId)) {
      // The upload already started for this group: its positions may be taken
      // on the server, so renumbering is unsafe. Fail loudly instead.
      unrepairable.set(groupId, groupItems);
      continue;
    }
    const ordered = groupItems.toSorted((a, b) => a.position - b.position).map(item => item.id);
    const snapshot = groupItems.map(item => ({ id: item.id, position: item.position, batchId: item.batchId }));
    let outcome: "ok" | "changed";
    try {
      outcome = await reorderPendingShareGroupIfUnchanged(groupId, ordered, snapshot);
    } catch {
      unrepairable.set(groupId, groupItems);
      continue;
    }
    if (outcome === "changed") {
      changed.set(groupId, groupItems);
      continue;
    }
    repaired = true;
    const expectedCount = Math.max(...groupItems.map(item => item.expectedCount), ordered.length);
    const rank = new Map(ordered.map((id, index) => [id, index] as const));
    next = next.map(item => {
      if (item.groupId !== groupId) return item;
      const nextRank = rank.get(item.id);
      return nextRank === undefined ? item : { ...item, position: nextRank, expectedCount };
    });
  }
  if (changed.size > 0) {
    // Another tab owns these groups now: show what storage holds instead of
    // the stale snapshot we repaired from.
    try {
      const fresh = await listPendingShares();
      const queue = sortItems(fresh.map(toShareItem));
      const freshIds = new Set(queue.map(item => item.id));
      const confirmed = next.filter(item => !freshIds.has(item.id) && (item.status === "saved" || item.status === "duplicate"));
      next = sortItems([...queue, ...confirmed]);
    } catch {
      // Keep the best-effort list; callers surface storage errors themselves.
    }
  }
  return { working: next, unrepairable, changed, repaired };
}

export function SharePage() {
  usePageTitle("Shared list");
  const [params] = useSearchParams();
  const received = params.get("received");
  const sharedTextParam = params.get("sharedText");
  const stashError = params.get("error");
  const [textCount, setTextCount] = useState<number | null>(null);
  const [itemsState, setItemsState] = useState<ShareItem[]>([]);
  const itemsRef = useRef<ShareItem[]>([]);
  const setItems = useCallback((next: ShareItem[] | ((current: ShareItem[]) => ShareItem[])) => {
    setItemsState(current => {
      const resolved = typeof next === "function" ? (next as (current: ShareItem[]) => ShareItem[])(current) : next;
      itemsRef.current = resolved;
      return resolved;
    });
  }, []);
  const items = itemsState;
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [started, setStarted] = useState(false);
  const [reordering, setReordering] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [confirmDiscardId, setConfirmDiscardId] = useState<string | null>(null);
  const [discardingId, setDiscardingId] = useState<string | null>(null);
  const [discardError, setDiscardError] = useState<string | null>(null);
  const processingRef = useRef(false);
  const reorderingRef = useRef(false);
  const autoStartedRef = useRef(false);
  const queryClient = useQueryClient();
  const online = useOnlineStatus();

  const update = useCallback((id: string, patch: Partial<ShareItem>) => {
    setItems(current => current.map(item => (item.id === id ? { ...item, ...patch } : item)));
  }, [setItems]);

  const invalidate = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ["captures"] });
    await queryClient.invalidateQueries({ queryKey: ["capture-counts"] });
    await queryClient.invalidateQueries({ queryKey: ["stats-activity"] });
  }, [queryClient]);

  const failMessages = useCallback((error: unknown, fallback: string) => {
    if (!online || isNetworkError(error)) return "Offline — file stays on this device. Try again when reconnected.";
    return error instanceof Error ? error.message : fallback;
  }, [online]);

  const uploadOne = useCallback(async (item: ShareItem, batchId: string) => {
    // Atomic cross-tab claim: the existence check and the uploading mark are
    // one IndexedDB transaction, and discard uses a transaction that refuses
    // to delete a claimed row. A discard that deleted first surfaces as
    // "missing" (drop the stale row); a claim by another tab surfaces as
    // "busy" (skip — that tab owns the upload at this batch position).
    // Without this, a discard confirmed between a separate existence check
    // and the network request would still upload the discarded screenshot.
    let claimed: Awaited<ReturnType<typeof claimPendingShareForUpload>>;
    try {
      claimed = await claimPendingShareForUpload(item.id);
    } catch {
      // Storage unreadable: fail closed. Uploading the cached File now could
      // send a screenshot another tab already discarded. Leave the row
      // retryable until storage can confirm the entry is still there.
      const message = "Could not confirm this file is still saved on this device. Nothing was uploaded — try again.";
      update(item.id, { status: "failed", message });
      try {
        await setPendingShareStatus(item.id, "failed", message);
      } catch {
        // The in-memory message already explains the retry.
      }
      return;
    }
    if (claimed.status === "missing") {
      setItems(current => current.filter(entry => entry.id !== item.id));
      return;
    }
    if (claimed.status === "busy") {
      // Another tab owns this file's upload; duplicates at the same batch
      // position would collide, so skip and let that pass resolve it.
      return;
    }
    const fresh = claimed.entry;
    const claimId = claimed.claimId;
    const file = fresh.blob instanceof File ? fresh.blob : new File([fresh.blob], fresh.name || item.file.name, { type: fresh.type || item.file.type });
    const position = fresh.position;
    const effectiveBatchId = fresh.batchId ?? batchId;
    update(item.id, { status: "uploading", message: undefined });
    // Claims are leases so a crashed tab is eventually recoverable. Renew
    // while this request is live; the unique claim id prevents a delayed
    // heartbeat/release from modifying a newer owner's lease.
    const heartbeat = window.setInterval(() => {
      void renewPendingShareUploadClaim(item.id, claimId).catch(() => false);
    }, 60_000);
    try {
      const result = await uploadCapture(file, { id: effectiveBatchId, position });
      try {
        const removed = await removePendingShareForUpload(item.id, claimId);
        if (!removed && await isPendingShareDiscardRequested(item.id)) {
          // A confirmed discard expired this claim while the tab was
          // suspended. Only the explicit tombstone authorizes compensation:
          // a missing row alone may mean another tab completed a retry and
          // must not cause deletion of its shared capture. Duplicates point at
          // an existing capture, which must never be deleted as compensation.
          if (!result.duplicate) {
            try {
              await deleteCapture(result.capture.id);
            } catch {
              update(item.id, {
                status: "saved",
                message: "The file was discarded here, but a late upload could not be removed from the server. Open it to delete it manually.",
                captureId: result.capture.id,
              });
              return;
            }
          }
          // The discard was observed and compensated: clear the tombstone so
          // it does not accumulate. Best-effort; a leftover is tiny (ids and
          // a timestamp, no screenshot bytes) and is kept deliberately rather
          // than pruned by age.
          try {
            await clearPendingShareDiscard(item.id);
          } catch {
            // The row is already gone from view; the tombstone stays until the
            // next successful compensation clears it.
          }
          setItems(current => current.filter(entry => entry.id !== item.id));
          return;
        }
      } catch {
        // The server confirmed the upload but the local delete failed: clear
        // our claim so a retry or discard is not blocked forever. A reload
        // replays the upload as a content-hash duplicate and clears the row.
        try {
          await releasePendingShareUploadClaim(item.id, claimId);
        } catch {
          // The message below already explains the reload may repeat the row.
        }
        update(item.id, {
          status: result.duplicate ? "duplicate" : "saved",
          message: "Saved on the server, but the local copy could not be cleared. Reloading may show it again.",
          captureId: result.capture.id,
        });
        return;
      }
      if (result.duplicate) {
        update(item.id, { status: "duplicate", message: "Already saved — showing the original instead of a copy.", captureId: result.capture.id });
      } else {
        update(item.id, { status: "saved", message: undefined, captureId: result.capture.id });
      }
    } catch (error) {
      const message = failMessages(error, "Upload failed.");
      update(item.id, { status: "failed", message });
      try {
        // Release the claim first so the status write persists uploading:false;
        // a discard landing between the two deletes the row and the status
        // write safely no-ops.
        await releasePendingShareUploadClaim(item.id, claimId);
        await setPendingShareStatus(item.id, "failed", message);
      } catch {
        // The screenshot bytes are still in IndexedDB; surface the upload error.
      }
    } finally {
      window.clearInterval(heartbeat);
    }
  }, [failMessages, update]);

  const processQueue = useCallback(async (reviewedSnapshot?: ReviewedShareOrderEntry[]) => {
    if (processingRef.current || reorderingRef.current) return;
    processingRef.current = true;
    setProcessing(true);
    setStarted(true);
    setLoadError(null);

    try {
      await withShareLock(async () => {
        // Reconcile with storage inside the lock: another tab may have
        // uploaded and removed entries while this tab was waiting.
        let fresh: PendingShare[];
        try {
          fresh = await listPendingShares();
        } catch {
          // Storage unreadable after Start was pressed: surface a retry
          // instead of leaving the files labelled as waiting with no error.
          setLoadError("Could not read the saved screenshots on this device. They are still stored — try again.");
          return;
        }
        const mapped = sortItems(fresh.map(toShareItem));
        const freshIds = new Set(mapped.map(item => item.id));
        const confirmed = itemsRef.current.filter(item => !freshIds.has(item.id) && (item.status === "saved" || item.status === "duplicate"));
        const reconciled = sortItems([...mapped, ...confirmed]);

        // Make any legacy duplicate positions durable and visible before
        // uploading. If a group's order could not be persisted, fail it loudly
        // rather than uploading into a server unique-violation. If something
        // was repaired, stop so the user can review the saved order instead of
        // uploading an order assigned silently on this click. If another tab
        // changed a group, the list already shows the refreshed storage state:
        // stop instead of uploading or overwriting it.
        const { working, unrepairable, changed, repaired } = await repairPositions(reconciled);
        setItems(working);
        const blockedGroups = new Set(unrepairable.keys());
        if (unrepairable.size > 0) {
          const message = "Could not save the screenshot order on this device. No files were uploaded. Try again.";
          for (const [, groupItems] of unrepairable) {
            for (const item of groupItems) {
              update(item.id, { status: "failed", message });
              try {
                await setPendingShareStatus(item.id, "failed", message);
              } catch {
                // Files remain stored; the message explains the retry.
              }
            }
          }
        }
        if (changed.size > 0) {
          setOrderError("The queue changed on this device (another tab may be uploading). The list was refreshed — check the order and try again.");
          setStarted(false);
          return;
        }
        if (repaired) {
          setOrderError("The screenshot order was saved on this device. Check it, then start the upload.");
          setStarted(false);
          return;
        }

        if (reviewedSnapshot) {
          const refreshedPending = working.filter(item => item.status !== "saved" && item.status !== "duplicate").map(({ id, groupId, position, batchId }) => ({ id, groupId, position, batchId }));
          if (!isReviewedShareOrderUnchanged(reviewedSnapshot, refreshedPending)) {
            setOrderError("The queue changed on this device (another tab may have changed the order). The list was refreshed — check the order and start again.");
            setStarted(false);
            return;
          }
        }

        const uploadable = working.filter(item => !blockedGroups.has(item.groupId) && !item.invalid && item.status !== "saved" && item.status !== "duplicate");
        if (uploadable.length === 0) return;
        const groups = new Map<string, ShareItem[]>();
        for (const item of uploadable) {
          const list = groups.get(item.groupId) ?? [];
          list.push(item);
          groups.set(item.groupId, list);
        }
        const batchByGroup = new Map<string, string>();
        // Pin the reviewed order before any network await: another tab can
        // reorder while this pass creates the server batch, and uploading
        // the stale positions would silently lose that confirmed order.
        // Batch claims compare the complete persisted group, not only
        // uploadable rows. Invalid files remain stored/reviewable and must
        // not make a valid sibling's snapshot appear stale. Build the
        // snapshot from `fresh` (rows still in IndexedDB), not `working`:
        // `working` retains confirmed rows for display after their IndexedDB
        // rows were deleted, and including a deleted id makes every later
        // retry report "changed" and block the group forever.
        const sortedByGroup = new Map<string, ShareItem[]>();
        const snapshotByGroup = new Map<string, Array<{ id: string; position: number; batchId: string | null }>>();
        const existingByGroup = new Map<string, string>();
        const freshByGroup = new Map<string, PendingShare[]>();
        for (const row of fresh) {
          if (!groups.has(row.groupId)) continue;
          const list = freshByGroup.get(row.groupId) ?? [];
          list.push(row);
          freshByGroup.set(row.groupId, list);
        }
        for (const [groupId, groupItems] of groups) {
          const sorted = groupItems.toSorted((a, b) => a.position - b.position);
          sortedByGroup.set(groupId, sorted);
          const completeGroup = freshByGroup.get(groupId) ?? [];
          snapshotByGroup.set(groupId, completeGroup.map(item => ({ id: item.id, position: item.position, batchId: item.batchId })));
          const existing = sorted.find(item => item.batchId)?.batchId ?? null;
          if (existing) existingByGroup.set(groupId, existing);
        }
        const refreshAndAbort = async () => {
          try {
            const latest = await listPendingShares();
            const queue = sortItems(latest.map(toShareItem));
            const latestIds = new Set(queue.map(item => item.id));
            const confirmed = itemsRef.current.filter(item => !latestIds.has(item.id) && (item.status === "saved" || item.status === "duplicate"));
            setItems(sortItems([...queue, ...confirmed]));
          } catch {
            // Keep the stale list; the message below still blocks upload.
          }
          setOrderError("The queue changed on this device (another tab may be uploading). The list was refreshed — check the order and try again.");
          setStarted(false);
        };
        // Verify groups that already have a batch id in one transaction: one
        // getAll for all groups instead of one full-store clone per group.
        // A reorder that landed after our reconcile read must force a
        // refresh, not an upload of the stale order.
        if (existingByGroup.size > 0) {
          let verified: Map<string, Awaited<ReturnType<typeof claimPendingShareBatchId>>> | null = null;
          try {
            verified = await claimPendingShareBatchIds(
              [...existingByGroup].map(([groupId, batchId]) => ({ groupId, batchId, snapshot: snapshotByGroup.get(groupId) })),
            );
          } catch {
            verified = null;
          }
          let stale = verified === null;
          if (!stale) {
            for (const groupId of existingByGroup.keys()) {
              const check = verified!.get(groupId);
              if (!check || (check.status !== "claimed" && check.status !== "already")) {
                stale = true;
                break;
              }
            }
          }
          if (stale) {
            await refreshAndAbort();
            return;
          }
          for (const [groupId, batchId] of existingByGroup) batchByGroup.set(groupId, batchId);
        }
        // Create server batches for groups that need one, then claim them in
        // one transaction with the same conditional semantics as the
        // single-group claim: without Web Locks two tabs can each create a
        // server batch for the same group, so the loser reuses the winner's
        // id; a zero match means the group vanished from storage between the
        // reconcile read and this write. The reviewed order snapshot is
        // checked in the same transaction, so a reorder across the
        // batch-creation network await refuses the write instead of uploading
        // stale positions.
        const pendingBatchByGroup = new Map<string, string>();
        for (const [groupId, sorted] of sortedByGroup) {
          if (existingByGroup.has(groupId) || batchByGroup.has(groupId)) continue;
          const expectedCount = Math.max(sorted[0]?.expectedCount ?? sorted.length, Math.max(...sorted.map(item => item.position)) + 1, sorted.length);
          try {
            const { batch: { id: batchId } } = await createUploadBatch(expectedCount, null);
            pendingBatchByGroup.set(groupId, batchId);
          } catch (error) {
            const message = failMessages(error, "Could not start the upload.");
            for (const item of sorted) {
              update(item.id, { status: "failed", message });
              try {
                await setPendingShareStatus(item.id, "failed", message);
              } catch {
                // Keep the in-memory message; the file itself is still stored.
              }
            }
          }
        }
        if (pendingBatchByGroup.size > 0) {
          let claims: Map<string, Awaited<ReturnType<typeof claimPendingShareBatchId>>> | null = null;
          try {
            claims = await claimPendingShareBatchIds(
              [...pendingBatchByGroup].map(([groupId, batchId]) => ({ groupId, batchId, snapshot: snapshotByGroup.get(groupId) })),
            );
          } catch {
            claims = null;
          }
          const claimedBatchByGroup = new Map<string, string>();
          for (const [groupId, batchId] of pendingBatchByGroup) {
            const claim = claims?.get(groupId);
            if (claim?.status === "changed") {
              await refreshAndAbort();
              return;
            }
            if (claim?.status === "already") {
              claimedBatchByGroup.set(groupId, claim.batchId);
              continue;
            }
            if (claim?.status === "claimed") {
              claimedBatchByGroup.set(groupId, batchId);
              continue;
            }
            // The batch id is not durable (missing group or storage error):
            // uploading now would split the story across batches after a
            // restart, so block this group.
            blockedGroups.add(groupId);
            const message = "Could not save the upload batch on this device. No files were uploaded. Try again.";
            for (const item of sortedByGroup.get(groupId) ?? []) {
              update(item.id, { status: "failed", message });
              try {
                await setPendingShareStatus(item.id, "failed", message);
              } catch {
                // Files remain stored; the message explains the retry.
              }
            }
          }
          for (const [groupId, batchId] of claimedBatchByGroup) batchByGroup.set(groupId, batchId);
          if (claimedBatchByGroup.size > 0) {
            setItems(current => current.map(item => {
              const batchId = claimedBatchByGroup.get(item.groupId);
              return batchId ? { ...item, batchId } : item;
            }));
          }
        }

        const uploadOrder = sortItems(uploadable);
        const uploadIndex = new Map(uploadOrder.map((item, index) => [item.id, index] as const));
        const queue = uploadable
          .filter(item => !blockedGroups.has(item.groupId))
          .map(item => ({ item, batchId: batchByGroup.get(item.groupId) ?? item.batchId }))
          .filter((entry): entry is { item: ShareItem; batchId: string } => Boolean(entry.batchId))
          .sort((a, b) => {
            if (a.item.groupId === b.item.groupId) return a.item.position - b.item.position;
            return (uploadIndex.get(a.item.id) ?? 0) - (uploadIndex.get(b.item.id) ?? 0);
          });

        let cursor = 0;
        const workers = Math.min(3, queue.length);
        await Promise.all(Array.from({ length: workers }, async () => {
          while (cursor < queue.length) {
            const entry = queue[cursor++];
            if (!entry) continue;
            await uploadOne(entry.item, entry.batchId);
          }
        }));
        try {
          await invalidate();
        } catch {
          // Uploads already confirmed; a stale inbox count is harmless.
        }
      });
    } catch {
      // The lock could not be taken or an unexpected failure interrupted the
      // pass: keep the on-screen list untouched so nothing is reported as
      // queued or lost without a durable write.
      setLoadError("Could not start the upload. Shared files are still saved on this device — try again.");
    } finally {
      processingRef.current = false;
      setProcessing(false);
    }
  }, [failMessages, invalidate, setItems, update, uploadOne]);

  const readQueue = useCallback(async () => {
    const pending = await listPendingShares();
    return repairPositions(sortItems(pending.map(toShareItem)));
  }, []);

  const loadPending = useCallback(async () => {
    if (processingRef.current) return;
    setLoadError(null);
    try {
      const { working, unrepairable } = await readQueue();
      if (processingRef.current) return;
      setItems(working);
      setLoaded(true);
      if (unrepairable.size > 0) {
        setLoadError("Could not save the screenshot order on this device. No files were uploaded. Try again.");
        return;
      }
      // Single fresh screenshot keeps the fast path; a set waits for order
      // review, and a stored failure needs an explicit retry. The snapshot is
      // passed so a share arriving between this read and the pass's re-read
      // stops the upload instead of uploading an unreviewed queue.
      const single = working.length === 1 ? working[0] : undefined;
      if (!autoStartedRef.current && single && !single.invalid && single.status === "waiting") {
        autoStartedRef.current = true;
        const snapshot = working
          .filter(item => item.status !== "saved" && item.status !== "duplicate")
          .map(({ id, groupId, position, batchId }) => ({ id, groupId, position, batchId }));
        void processQueue(snapshot);
      }
    } catch {
      // Storage unreadable: the files may still be on this device, so show a
      // retry instead of the empty state.
      setLoaded(true);
      setLoadError("Could not read the saved screenshots on this device. They are still stored — try again.");
    }
  }, [processQueue, readQueue, setItems]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        // Repair and show legacy positions before Start so the reviewed order
        // is the one that uploads.
        const { working, unrepairable } = await readQueue();
        if (cancelled || processingRef.current) return;
        setItems(working);
        setLoaded(true);
        if (unrepairable.size > 0) {
          setLoadError("Could not save the screenshot order on this device. No files were uploaded. Try again.");
          return;
        }
        // Single fresh screenshot keeps the fast path; a set waits for order
        // review, and a stored failure needs an explicit retry. The snapshot
        // is passed so a share arriving between this read and the pass's
        // re-read stops the upload instead of uploading an unreviewed queue.
        const single = working.length === 1 ? working[0] : undefined;
        if (!autoStartedRef.current && single && !single.invalid && single.status === "waiting") {
          autoStartedRef.current = true;
          const snapshot = working
            .filter(item => item.status !== "saved" && item.status !== "duplicate")
            .map(({ id, groupId, position, batchId }) => ({ id, groupId, position, batchId }));
          void processQueue(snapshot);
        }
      } catch {
        if (!cancelled) {
          setLoaded(true);
          setLoadError("Could not read the saved screenshots on this device. They are still stored — try again.");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [processQueue, readQueue, setItems]);

  const startAll = useCallback(() => {
    if (reorderingRef.current) return;
    setOrderError(null);
    setDiscardError(null);
    // loadError is cleared by processQueue only when a pass actually starts,
    // so a click that early-returns can never dismiss the error silently.
    const reviewedSnapshot = itemsRef.current
      .filter(item => item.status !== "saved" && item.status !== "duplicate")
      .map(({ id, groupId, position, batchId }) => ({ id, groupId, position, batchId }));
    void processQueue(reviewedSnapshot);
  }, [processQueue]);

  const retryItem = useCallback(async (target: ShareItem) => {
    if (target.invalid || processingRef.current || reorderingRef.current) return;
    processingRef.current = true;
    setProcessing(true);
    update(target.id, { status: "uploading", message: undefined, captureId: undefined });
    try {
      await withShareLock(async () => {
        const fresh = await listPendingShares();
        const freshTarget = fresh.find(item => item.id === target.id);
        const reviewedPending = itemsRef.current
          .filter(item => item.status !== "saved" && item.status !== "duplicate")
          .map(({ id, groupId, position, batchId }) => ({ id, groupId, position, batchId }));
        const refreshedPending = fresh.map(({ id, groupId, position, batchId }) => ({ id, groupId, position, batchId }));
        if (!freshTarget?.batchId && !isReviewedShareOrderUnchanged(reviewedPending, refreshedPending)) {
          const queue = sortItems(fresh.map(toShareItem));
          const freshIds = new Set(queue.map(item => item.id));
          const confirmed = itemsRef.current.filter(item => !freshIds.has(item.id) && (item.status === "saved" || item.status === "duplicate"));
          setItems(sortItems([...queue, ...confirmed]));
          setOrderError("The queue changed on this device (another tab may have changed the order). The list was refreshed — check the order and retry.");
          return;
        }
        // Same legacy hazard as processQueue: a group whose rows all
        // normalize to one position would collide on the server's unique
        // (batch, position) pair. Repair the whole group before uploading one.
        // The write is compare-and-swap: when another tab changed the group
        // (or started its upload), the write is skipped and the list is
        // refreshed instead of overwritten.
        const targetGroup = fresh.filter(item => item.groupId === target.groupId);
        if (targetGroup.length > 1 && new Set(targetGroup.map(item => item.position)).size !== targetGroup.length) {
          if (targetGroup.some(item => item.batchId)) {
            const message = "Could not save the screenshot order on this device. No files were uploaded. Try again.";
            update(target.id, { status: "failed", message });
            try {
              await setPendingShareStatus(target.id, "failed", message);
            } catch {
              // Files remain stored; the message explains the retry.
            }
            return;
          }
          const ordered = targetGroup.toSorted((a, b) => a.position - b.position).map(item => item.id);
          const snapshot = targetGroup.map(item => ({ id: item.id, position: item.position, batchId: item.batchId }));
          let outcome: "ok" | "changed";
          try {
            outcome = await reorderPendingShareGroupIfUnchanged(target.groupId, ordered, snapshot);
          } catch {
            const message = "Could not save the screenshot order on this device. No files were uploaded. Try again.";
            update(target.id, { status: "failed", message });
            try {
              await setPendingShareStatus(target.id, "failed", message);
            } catch {
              // Files remain stored; the message explains the retry.
            }
            return;
          }
          // Show the stored order and let the user start it, rather than
          // silently uploading at positions they never reviewed.
          const repairedQueue = sortItems((await listPendingShares()).map(toShareItem));
          const repairedIds = new Set(repairedQueue.map(item => item.id));
          const repairedConfirmed = itemsRef.current.filter(item => !repairedIds.has(item.id) && (item.status === "saved" || item.status === "duplicate"));
          setItems(sortItems([...repairedQueue, ...repairedConfirmed]));
          setOrderError(outcome === "changed"
            ? "The queue changed on this device (another tab may be uploading). The list was refreshed — check the order and try again."
            : "The screenshot order was saved on this device. Check it, then start the upload.");
          return;
        }
        const entry = fresh.find(item => item.id === target.id);
        if (!entry) {
          // Gone from storage (uploaded in another tab): refresh the list.
          const queue = sortItems(fresh.map(toShareItem));
          const freshIds = new Set(queue.map(item => item.id));
          const confirmed = itemsRef.current.filter(item => !freshIds.has(item.id) && (item.status === "saved" || item.status === "duplicate"));
          setItems(sortItems([...queue, ...confirmed]));
          return;
        }
        let batchId = entry.batchId;
        if (!batchId) {
          const groupItems = fresh.filter(item => item.groupId === entry.groupId);
          const orderSnapshot = fresh.filter(item => item.groupId === entry.groupId).map(item => ({ id: item.id, position: item.position, batchId: item.batchId }));
          const expectedCount = Math.max(entry.expectedCount, entry.position + 1, groupItems.length || 1);
          try {
            ({ batch: { id: batchId } } = await createUploadBatch(expectedCount, null));
          } catch (error) {
            const message = failMessages(error, "Could not start the upload.");
            update(target.id, { status: "failed", message });
            try {
              await setPendingShareStatus(target.id, "failed", message);
            } catch {
              // Files remain stored; the message explains the retry.
            }
            return;
          }
          let batchPersisted = false;
          let orderChanged = false;
          try {
            const claim = await claimPendingShareBatchId(entry.groupId, batchId, orderSnapshot);
            if (claim.status === "already") batchId = claim.batchId;
            if (claim.status === "changed") orderChanged = true;
            else batchPersisted = claim.status !== "missing";
          } catch {
            batchPersisted = false;
          }
          if (orderChanged) {
            const repairedQueue = sortItems((await listPendingShares()).map(toShareItem));
            const repairedIds = new Set(repairedQueue.map(item => item.id));
            const repairedConfirmed = itemsRef.current.filter(item => !repairedIds.has(item.id) && (item.status === "saved" || item.status === "duplicate"));
            setItems(sortItems([...repairedQueue, ...repairedConfirmed]));
            setOrderError("The queue changed on this device (another tab may be uploading). The list was refreshed — check the order and try again.");
            return;
          }
          if (!batchPersisted) {
            const message = "Could not save the upload batch on this device. No files were uploaded. Try again.";
            update(target.id, { status: "failed", message });
            try {
              await setPendingShareStatus(target.id, "failed", message);
            } catch {
              // Files remain stored; the message explains the retry.
            }
            return;
          }
          setItems(current => current.map(item => (item.groupId === entry.groupId ? { ...item, batchId } : item)));
        }
        const file = entry.blob instanceof File ? entry.blob : new File([entry.blob], entry.name || target.file.name, { type: entry.type || target.file.type });
        await uploadOne({ ...target, file, position: entry.position, expectedCount: entry.expectedCount, batchId }, batchId);
        try {
          await invalidate();
        } catch {
          // Uploads already confirmed; a stale inbox count is harmless and
          // must not flip the row back to a retryable failure.
        }
      });
    } catch {
      // Storage read failed: leave the row retryable instead of guessing.
      const message = failMessages(new Error("Could not read the saved files on this device."), "Could not read the saved files on this device.");
      update(target.id, { status: "failed", message });
    } finally {
      processingRef.current = false;
      setProcessing(false);
    }
  }, [failMessages, invalidate, setItems, update, uploadOne]);

  const moveItem = useCallback(async (target: ShareItem, direction: -1 | 1) => {
    if (processing || processingRef.current || reorderingRef.current || target.invalid || target.status === "saved" || target.status === "duplicate" || target.status === "uploading") return;
    const previous = itemsRef.current;
    // Lock the order once the set has started uploading. The batch id is
    // persisted before the first upload, so unlike the saved/duplicate flags
    // it survives a reload: remaining files keep their original positions
    // because a saved capture's server position is fixed.
    if (previous.some(item => item.groupId === target.groupId && (item.status === "saved" || item.status === "duplicate" || item.batchId))) {
      setOrderError("Order is locked for this set because the upload already started. Remaining files keep their original positions.");
      return;
    }
    const group = previous.filter(item => item.groupId === target.groupId).sort((a, b) => a.position - b.position);
    // Only permute entries still awaiting upload; saved rows are gone from
    // storage and must keep their server positions.
    if (group.some(item => item.status === "saved" || item.status === "duplicate" || item.status === "uploading")) return;
    const index = group.findIndex(item => item.id === target.id);
    const other = group[index + direction];
    if (index < 0 || !other) return;
    if (other.status === "saved" || other.status === "duplicate" || other.status === "uploading") return;
    const orderedIds = group.map(item => item.id);
    const [moved] = orderedIds.splice(index, 1);
    if (!moved) return;
    orderedIds.splice(index + direction, 0, moved);
    // Reuse the group's current position slots instead of renumbering from
    // zero, mirroring reorderPendingShareGroup: a slot taken by an already
    // uploaded capture is not in this list, so it can never be reassigned.
    // Non-distinct slots (legacy rows that all normalize to 0) fall back to
    // indices through the shared helper, exactly like storage does.
    const slots = resolvePositionSlots(group.map(item => item.position), group.length);
    const expectedCount = Math.max(...group.map(item => item.expectedCount), orderedIds.length, (slots[slots.length - 1] ?? -1) + 1, 1);
    const positionById = new Map(orderedIds.map((id, rank) => [id, slots[rank] ?? rank] as const));
    const optimistic = previous.map(item => {
      const next = positionById.get(item.id);
      return next === undefined ? item : { ...item, position: next, expectedCount };
    });
    reorderingRef.current = true;
    setReordering(true);
    setItems(optimistic);
    setOrderError(null);
    try {
      await withShareLock(async () => {
        // Atomic compare-and-swap: the store re-reads the group inside the
        // same transaction that writes the new order, so a concurrent upload,
        // discard, or reorder in another tab rejects the write instead of
        // being overwritten. The batch id is part of the comparison: a tab
        // that confirmed an upload but failed to delete its local row leaves
        // every id and position in place, yet those positions are taken on
        // the server.
        const snapshot = group.map(item => ({ id: item.id, position: item.position, batchId: item.batchId }));
        const outcome = await reorderPendingShareGroupIfUnchanged(target.groupId, orderedIds, snapshot);
        if (outcome === "changed") {
          throw new Error("share-group-changed");
        }
      });
    } catch (error) {
      if (error instanceof Error && error.message === "share-group-changed") {
        // Our snapshot was stale: refresh from storage instead of writing, so
        // a retry uses positions another tab did not already consume.
        try {
          const fresh = await listPendingShares();
          const queue = sortItems(fresh.map(toShareItem));
          const freshIds = new Set(queue.map(item => item.id));
          const confirmed = itemsRef.current.filter(item => !freshIds.has(item.id) && (item.status === "saved" || item.status === "duplicate"));
          setItems(sortItems([...queue, ...confirmed]));
          setOrderError("The queue changed on this device (another tab may be uploading). The list was refreshed — check the order and try again.");
        } catch {
          setItems(previous);
          setOrderError("Could not save the new order on this device. The previous order was restored — try moving it again.");
        }
      } else {
        // The order is not durable: restore what storage still holds so the
        // upload can never use an order the device did not confirm.
        setItems(previous);
        setOrderError("Could not save the new order on this device. The previous order was restored — try moving it again.");
      }
    } finally {
      reorderingRef.current = false;
      setReordering(false);
    }
  }, [processing, setItems]);

  const splitItem = useCallback(async (target: ShareItem) => {
    if (processing || processingRef.current || reorderingRef.current) return;
    if (target.invalid || target.status === "saved" || target.status === "duplicate" || target.status === "uploading") return;
    // Only legacy-derived sets can be split: their grouping is a proximity
    // guess, while an explicit group id is the share's true identity.
    if (!target.groupId.startsWith("legacy:")) return;
    // Partition in display order: this file and everything after it becomes a
    // separate story. Refuse a locked, uploading, or single-file group, and a
    // split with nothing before this file.
    const group = itemsRef.current.filter(item => item.groupId === target.groupId).sort((a, b) => a.position - b.position);
    if (group.length < 2) return;
    if (group.some(item => item.batchId || item.status === "saved" || item.status === "duplicate" || item.status === "uploading")) return;
    const index = group.findIndex(item => item.id === target.id);
    if (index <= 0) return;
    const keepIds = group.slice(0, index).map(item => item.id);
    // Pin the reviewed membership and order: the transaction rejects the
    // split when another tab changed the group while we waited for the lock.
    const snapshot = group.map(item => ({ id: item.id, position: item.position, batchId: item.batchId }));
    reorderingRef.current = true;
    setReordering(true);
    try {
      const outcome = await withShareLock(() => splitPendingShareGroup(target.groupId, keepIds, snapshot));
      const fresh = await listPendingShares();
      const queue = sortItems(fresh.map(toShareItem));
      const freshIds = new Set(queue.map(item => item.id));
      const confirmed = itemsRef.current.filter(item => !freshIds.has(item.id) && (item.status === "saved" || item.status === "duplicate"));
      setItems(sortItems([...queue, ...confirmed]));
      setOrderError(outcome === "changed"
        ? "The queue changed on this device (another tab may be uploading). The list was refreshed — check the order and try again."
        : "Split into two stories. Check each order, then start the upload.");
    } catch {
      setOrderError("Could not split the set on this device. Try again.");
    } finally {
      reorderingRef.current = false;
      setReordering(false);
    }
  }, [processing, setItems]);

  const discardItem = useCallback(async (target: ShareItem) => {
    if (processing || processingRef.current || reorderingRef.current || discardingId) return;
    if (confirmDiscardId !== target.id) {
      setConfirmDiscardId(target.id);
      setDiscardError(null);
      return;
    }
    setDiscardingId(target.id);
    try {
      await withShareLock(async () => {
        // Atomic delete-if-idle: the row is removed only when no tab holds an
        // upload claim for it, in a single transaction. Without Web Locks a
        // separate list-then-delete would let an upload claim land between the
        // two steps, uploading a file the user just confirmed to discard.
        let outcome: Awaited<ReturnType<typeof removePendingShareIfIdle>>;
        try {
          outcome = await removePendingShareIfIdle(target.id);
        } catch {
          throw new Error("share-discard-unavailable");
        }
        if (outcome === "deleted") {
          setItems(current => current.filter(item => item.id !== target.id));
          setConfirmDiscardId(null);
          setDiscardError(null);
          return;
        }
        // Missing (uploaded elsewhere) or blocked (uploading in another tab):
        // refresh so the user sees the true state instead of a stale row.
        try {
          const fresh = await listPendingShares();
          const queue = sortItems(fresh.map(toShareItem));
          const freshIds = new Set(queue.map(item => item.id));
          const confirmed = itemsRef.current.filter(item => !freshIds.has(item.id) && (item.status === "saved" || item.status === "duplicate"));
          setItems(sortItems([...queue, ...confirmed]));
        } catch {
          // Keep the stale row; the message below still explains the retry.
        }
        if (outcome === "uploading") {
          setConfirmDiscardId(null);
          setDiscardError(`Could not discard ${target.file.name} because an upload claim is active. If another tab is still uploading, wait for it to finish, then delete it from the inbox if needed. If that tab stopped responding, wait for the claim to expire and confirm discard again.`);
        } else {
          setConfirmDiscardId(null);
        }
      });
    } catch {
      // Keep the row: the file is still on this device and stays retryable.
      setDiscardError(`Could not discard ${target.file.name} — it is still saved on this device. Try again.`);
    } finally {
      setDiscardingId(null);
    }
  }, [confirmDiscardId, discardingId, processing, setItems]);

  const saved = items.filter(item => item.status === "saved").length;
  const duplicates = items.filter(item => item.status === "duplicate").length;
  const failed = items.filter(item => item.status === "failed").length;
  const retryableFailed = items.filter(item => item.status === "failed" && !item.invalid).length;
  const pendingCount = items.filter(item => item.status === "waiting" || item.status === "uploading").length;
  const groupCount = new Set(items.map(item => item.groupId)).size;
  // Precompute per-group size, lock state, and first position once per
  // render. The list below used to filter the whole array twice and sort the
  // group for every row, which repeats O(N) work per row (O(N^2) per render)
  // on every per-file status update during a large upload.
  const groupMeta = new Map<string, { size: number; locked: boolean; firstId: string }>();
  for (const item of items) {
    const meta = groupMeta.get(item.groupId);
    const locked = item.status === "saved" || item.status === "duplicate" || Boolean(item.batchId);
    if (!meta) {
      groupMeta.set(item.groupId, { size: 1, locked, firstId: item.id });
      continue;
    }
    meta.size += 1;
    if (locked) meta.locked = true;
  }
  // First position is the smallest position in the group, so track it in a
  // second linear pass without sorting.
  const groupFirstPosition = new Map<string, number>();
  for (const item of items) {
    const current = groupFirstPosition.get(item.groupId);
    if (current === undefined || item.position < current) {
      groupFirstPosition.set(item.groupId, item.position);
      groupMeta.get(item.groupId)!.firstId = item.id;
    }
  }

  return (
    <div className="paper-grid min-h-dvh">
      <OfflineBanner />
      <main data-page="share" className="mx-auto w-full max-w-3xl px-4 py-10 md:px-8 md:py-16">
        <h1 className="mt-4 text-[clamp(2.2rem,5vw,3.6rem)] font-black leading-none tracking-[-0.04em]">Receiving shares</h1>
        <p className="mt-4 max-w-xl leading-relaxed text-muted-foreground">
          {received !== null && received !== "0" ? `${received} file${received === "1" ? "" : "s"} arrived through the share sheet. ` : ""}
          {sharedTextParam !== null ? `Shared text arrived through the share sheet. ` : ""}
          {received === null && sharedTextParam === null ? `Shares arrive here from the share sheet. ` : ""}
          Files and text stay on this device until Wordkeep confirms each save. Check the story order, then start the upload.
        </p>
        {stashError === "stash" && (
          <Alert className="mt-6">The shared content could not be saved on this device. Please share again from the source app.</Alert>
        )}
        {!online && (
          <Alert className="mt-6 bg-sticker-yellow text-sticker-ink">
            {typeof navigator !== "undefined" && !navigator.onLine
              ? "Your device reports no connection. Shared files are safe on this device and can be retried after reconnecting. The inbox still needs internet."
              : "Wordkeep could not be reached. Shared files are safe on this device and can be retried. The inbox still needs a working connection."}
          </Alert>
        )}
        {orderError && <Alert className="mt-6">{orderError}</Alert>}
        {discardError && <Alert className="mt-6">{discardError}</Alert>}
        <SharedTextSection onCountChange={setTextCount} />
        {loadError && items.length > 0 && (
          <Alert className="mt-6">
            {loadError}{" "}
            <button type="button" className="underline underline-offset-2 disabled:no-underline disabled:opacity-55" disabled={processing || reordering} onClick={startAll}>Try again</button>
          </Alert>
        )}
        {!loaded ? (
          <p className="mt-8 font-mono text-xs font-bold uppercase tracking-wider text-muted-foreground">Checking for shared files…</p>
        ) : loadError && items.length === 0 ? (
          <section className="mt-8 rounded-2xl border-2 border-ink bg-card p-8 text-center shadow-hard">
            <IconSticker tone="pink" size="lg" className="mx-auto"><TriangleExclamationPoint size={30} strokeWidth={2.25} /></IconSticker>
            <h2 className="mt-4 text-2xl font-black">Could not read saved screenshots.</h2>
            <p className="mt-2 text-muted-foreground">{loadError}</p>
            <Button className="mt-6" onClick={() => void loadPending()}>Try again</Button>
          </section>
        ) : items.length === 0 && (textCount === null || textCount > 0) ? (
          textCount === null ? null : (
            <p className="mt-8 font-mono text-xs font-bold uppercase tracking-wider text-muted-foreground">No screenshots in this share — see the shared text above.</p>
          )
        ) : items.length === 0 ? (
          <section className="mt-8 rounded-2xl border-2 border-dashed border-ink bg-muted/40 p-8 text-center">
            <IconSticker tone="pink" size="lg" className="mx-auto"><Inbox size={30} strokeWidth={2.25} /></IconSticker>
            <h2 className="mt-4 text-2xl font-black">Nothing shared yet.</h2>
            <p className="mt-2 text-muted-foreground">Share a screenshot or some text from any app to Wordkeep and it will land here.</p>
            <Button asChild className="mt-6"><Link to="/inbox">Open inbox</Link></Button>
          </section>
        ) : (
          <>
            {pendingCount > 0 && !started && (
              <section className="mt-8 rounded-2xl border-2 border-ink bg-card p-4 shadow-hard">
                <p className="text-sm font-bold">Check the story order ({groupCount} set{groupCount === 1 ? "" : "s"}).</p>
                <p className="mt-1 text-sm text-muted-foreground">Numbers become the saved order. Order cannot be changed after upload starts.</p>
                <Button className="mt-3" disabled={processing || reordering} onClick={startAll}><Play strokeWidth={2.25} /> {reordering ? "Saving order…" : "Start upload"}</Button>
              </section>
            )}
            {pendingCount > 0 && started && (
              <div className="mt-8">
                <Button disabled={processing || reordering} onClick={startAll}><Play strokeWidth={2.25} /> {processing ? "Uploading…" : reordering ? "Saving order…" : "Start upload"}</Button>
              </div>
            )}
            {retryableFailed > 0 && !processing && !reordering && (
              <div className="mt-4">
                <Button variant="secondary" onClick={startAll}><Play strokeWidth={2.25} /> Retry {retryableFailed} failed</Button>
              </div>
            )}
            <section className="mt-4 divide-y-2 divide-ink overflow-hidden rounded-2xl border-2 border-ink bg-card shadow-hard">
              {items.map(item => {
                const meta = groupMeta.get(item.groupId);
                const groupSize = meta?.size ?? 1;
                const groupLocked = meta?.locked ?? false;
                // Rank within the displayed group order: splitting is offered
                // from the second file on, so both resulting stories are
                // non-empty.
                const isFirstInGroup = (meta?.firstId ?? item.id) === item.id;
                const armed = confirmDiscardId === item.id;
                const discarding = discardingId === item.id;
                // After a partial upload the remaining slots keep their story
                // positions (e.g. 2 and 3 of 3), so count against the story.
                const total = Math.max(item.expectedCount, groupSize);
                return (
                  <div key={item.id} className="flex items-center gap-3 p-4">
                    <span aria-label={`Position ${item.position + 1} of ${total}`} title={`Position ${item.position + 1} of ${total}`} className="grid size-8 shrink-0 place-items-center rounded-md border-2 border-sticker-ink bg-sticker-yellow font-mono text-xs font-black text-sticker-ink shadow-hard-sm">
                      {item.position + 1}
                    </span>
                    <FileImage className="shrink-0" strokeWidth={2.25} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold">{item.file.name}</p>
                      <p className={`truncate font-mono text-[0.6875rem] uppercase tracking-wider ${item.status === "failed" ? "text-destructive" : "text-muted-foreground"}`}>
                        {item.message ?? item.status}
                      </p>
                    </div>
                    {!processing && !reordering && (item.status === "waiting" || item.status === "failed") && !item.invalid && groupSize > 1 && !groupLocked && (
                      <span className="flex shrink-0 gap-1">
                        <Button variant="ghost" size="icon" onClick={() => void moveItem(item, -1)} aria-label={`Move ${item.file.name} earlier`}><ArrowUp /></Button>
                        <Button variant="ghost" size="icon" onClick={() => void moveItem(item, 1)} aria-label={`Move ${item.file.name} later`}><ArrowDown /></Button>
                        {item.groupId.startsWith("legacy:") && !isFirstInGroup && (
                          <Button variant="ghost" size="icon" onClick={() => void splitItem(item)} aria-label={`Split into a separate story from ${item.file.name}`} title="Split into a separate story from this file on"><Scissors /></Button>
                        )}
                      </span>
                    )}
                    {item.status === "uploading" && <IconSticker tone="yellow" size="sm"><RotateCw className="animate-spin" size={14} strokeWidth={2.25} /></IconSticker>}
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
                    {item.status === "failed" && (
                      <>
                        <IconSticker tone="pink" size="sm"><TriangleExclamationPoint size={14} strokeWidth={2.25} /></IconSticker>
                        {!item.invalid && (
                          <Button variant="ghost" size="icon" disabled={processing || reordering} onClick={() => void retryItem(item)} aria-label={`Retry ${item.file.name}`}>
                            <RotateCw />
                          </Button>
                        )}
                      </>
                    )}
                    {item.status !== "uploading" && item.status !== "saved" && item.status !== "duplicate" && (
                      armed
                        ? <Button variant="destructive" size="sm" disabled={discarding} onClick={() => void discardItem(item)} aria-label={`Confirm discard ${item.file.name}`}>{discarding ? "Discarding…" : "Confirm discard"}</Button>
                        : <Button variant="ghost" size="icon" disabled={processing || reordering || discarding} onClick={() => void discardItem(item)} aria-label={`Discard ${item.file.name}`} title="Discard this file from this device"><Trash /></Button>
                    )}
                  </div>
                );
              })}
            </section>
          </>
        )}
        {items.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 font-mono text-[0.6875rem] font-bold uppercase tracking-wider">
            <span>{items.length} files · {saved} saved{duplicates > 0 && ` · ${duplicates} duplicate`} · {failed} failed</span>
            <Button asChild variant="ghost" size="sm"><Link to="/inbox">Open inbox</Link></Button>
          </div>
        )}
      </main>
    </div>
  );
}
