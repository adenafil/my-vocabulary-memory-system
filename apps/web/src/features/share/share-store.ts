/* IndexedDB bridge for files received through the Web Share Target.
 * The service worker stashes shared files here before redirecting to /share,
 * so they survive the login redirect when the user is signed out.
 *
 * Safety rule: entries stay in IndexedDB until the server confirms the upload
 * (or a duplicate). The Share page deletes by id only after a confirmed
 * response, so a lost connection or a closed app never drops a screenshot.
 */

export type PendingShareStatus = "pending" | "failed";

export type PendingShare = {
  id: string;
  groupId: string;
  position: number;
  expectedCount: number;
  batchId: string | null;
  status: PendingShareStatus;
  uploading: boolean;
  uploadClaimId?: string | undefined;
  uploadClaimExpiresAt?: number | undefined;
  discardRequested?: boolean | undefined;
  lastError?: string | undefined;
  name: string;
  type: string;
  blob: Blob;
  title: string;
  text: string;
  url: string;
  receivedAt: string;
};

const DB_NAME = "wordkeep-share";
const STORE = "pending";
const DISCARD_TOMBSTONE_PREFIX = "__wordkeep-discard__:";
/* Stay at version 1: the store schema (keyPath "id") has never changed, and
 * bumping the version without a migration makes an older service worker's
 * open(..., 1) fail with VersionError while the new page already runs at the
 * higher version, dropping shares routed through that worker. */
const DB_VERSION = 1;
const MAX_BATCH_FILES = 200;

function openAtVersion(version?: number): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = version === undefined ? indexedDB.open(DB_NAME) : indexedDB.open(DB_NAME, version);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function isVersionError(error: unknown): boolean {
  return (error as { name?: string } | null | undefined)?.name === "VersionError";
}

function openDb(): Promise<IDBDatabase> {
  // A database already upgraded to a higher version by an interim rollout
  // rejects open(..., 1) with VersionError. Fall back to the stored version
  // so those rows stay reachable instead of failing every share operation.
  return openAtVersion(DB_VERSION).catch((error) => {
    if (isVersionError(error)) return openAtVersion(undefined);
    throw error;
  });
}

/**
 * Receipt-time gap that still counts as one legacy share. Files from a single
 * v1 share land milliseconds apart (one synchronous stash loop), even when
 * they straddle a second boundary; shares the user sent separately are
 * practically always farther apart. Gaps above this split legacy rows into
 * separate reviewable queues.
 */
export const LEGACY_GROUP_GAP_MS = 5_000;

function explicitGroupId(row: Record<string, unknown>): string | null {
  return typeof row.groupId === "string" && row.groupId ? row.groupId : null;
}

function isDiscardTombstone(row: Record<string, unknown>): boolean {
  return row.discardTombstone === true;
}

function legacyReceivedAtMs(row: Record<string, unknown>): number | null {
  if (typeof row.receivedAt !== "string") return null;
  const ms = new Date(row.receivedAt).getTime();
  return Number.isNaN(ms) ? null : ms;
}

/**
 * Group ids for a full set of raw rows. Rows with an explicit group id keep
 * it. Legacy v1 rows carry no group id and stamped `receivedAt` per file, so
 * no single timestamp can identify a share: cluster legacy rows by
 * receipt-time proximity instead. Every caller that matches raw rows by group
 * must go through this map, or a repair would silently skip legacy rows.
 */
function assignGroupIds(rows: Array<Record<string, unknown>>): Map<Record<string, unknown>, string> {
  const assigned = new Map<Record<string, unknown>, string>();
  const legacy: Array<{ row: Record<string, unknown>; ms: number }> = [];
  for (const row of rows) {
    const explicit = explicitGroupId(row);
    if (explicit) {
      assigned.set(row, explicit);
      continue;
    }
    const ms = legacyReceivedAtMs(row);
    if (ms === null) {
      // No usable timestamp: isolate by raw value so unrelated rows can never
      // merge through this fallback.
      assigned.set(row, typeof row.receivedAt === "string" && row.receivedAt ? row.receivedAt : `legacy:${String(row.id ?? "")}`);
    } else {
      legacy.push({ row, ms });
    }
  }
  legacy.sort((a, b) => a.ms - b.ms);
  let clusterId: string | null = null;
  let previousMs = 0;
  for (const { row, ms } of legacy) {
    if (clusterId === null || ms - previousMs > LEGACY_GROUP_GAP_MS) {
      clusterId = `legacy:${new Date(ms).toISOString()}`;
    }
    assigned.set(row, clusterId);
    previousMs = ms;
  }
  return assigned;
}

function normalizeEntry(raw: Record<string, unknown>, groupId: string): PendingShare {
  const id = typeof raw.id === "string" ? raw.id : crypto.randomUUID();
  const receivedAt = typeof raw.receivedAt === "string" ? raw.receivedAt : new Date().toISOString();
  const position = typeof raw.position === "number" && Number.isInteger(raw.position) && raw.position >= 0 ? raw.position : 0;
  const expectedCount = typeof raw.expectedCount === "number" && Number.isInteger(raw.expectedCount) && raw.expectedCount >= 1 ? raw.expectedCount : 1;
  return {
    id,
    groupId,
    position,
    expectedCount,
    batchId: typeof raw.batchId === "string" && raw.batchId ? raw.batchId : null,
    status: raw.status === "failed" ? "failed" : "pending",
    uploading: raw.uploading === true,
    ...(typeof raw.uploadClaimId === "string" ? { uploadClaimId: raw.uploadClaimId } : {}),
    ...(typeof raw.uploadClaimExpiresAt === "number" ? { uploadClaimExpiresAt: raw.uploadClaimExpiresAt } : {}),
    ...(typeof raw.lastError === "string" && raw.lastError ? { lastError: raw.lastError } : {}),
    name: typeof raw.name === "string" ? raw.name : "shared-image",
    type: typeof raw.type === "string" ? raw.type : "",
    blob: raw.blob as Blob,
    title: typeof raw.title === "string" ? raw.title : "",
    text: typeof raw.text === "string" ? raw.text : "",
    url: typeof raw.url === "string" ? raw.url : "",
    receivedAt,
  };
}

function sortShares(a: PendingShare, b: PendingShare): number {
  if (a.receivedAt !== b.receivedAt) return a.receivedAt < b.receivedAt ? -1 : 1;
  if (a.groupId !== b.groupId) return a.groupId < b.groupId ? -1 : 1;
  return a.position - b.position;
}

/**
 * Resolve the position slots a reorder may assign. Valid, distinct slots are
 * reused as-is so a position taken by an already-uploaded (and therefore
 * removed) capture is never handed out again. Anything else — missing,
 * invalid, or duplicated positions such as legacy rows that all normalize to
 * 0 — falls back to plain indices so every caller agrees on the numbering.
 */
export function resolvePositionSlots(positions: Array<unknown>, count: number): number[] {
  const valid = positions
    .filter((position): position is number => typeof position === "number" && Number.isInteger(position) && position >= 0)
    .sort((a, b) => a - b);
  if (valid.length !== count || new Set(valid).size !== valid.length) {
    return Array.from({ length: count }, (_, index) => index);
  }
  return valid;
}

export type ShareGroupSnapshotEntry = { id: string; position: number; batchId: string | null };
export type ReviewedShareOrderEntry = ShareGroupSnapshotEntry & { groupId: string };

/** Compare the visible, user-reviewed membership/order with a fresh read. */
export function isReviewedShareOrderUnchanged(
  reviewed: ReviewedShareOrderEntry[],
  fresh: ReviewedShareOrderEntry[],
): boolean {
  if (reviewed.length !== fresh.length) return false;
  const byId = new Map(reviewed.map(item => [item.id, item] as const));
  return fresh.every(item => {
    const previous = byId.get(item.id);
    return previous !== undefined && previous.groupId === item.groupId &&
      previous.position === item.position && (previous.batchId ?? null) === (item.batchId ?? null);
  });
}

/**
 * True when none of the group's rows were added, removed, moved, or newly
 * assigned to an upload batch since the snapshot — i.e. persisting an
 * optimistic reorder is still safe. In particular a batch id appearing after
 * the snapshot means another tab may already have uploaded at these
 * positions (even if a failed local delete kept every row and position in
 * place), so the reorder must not go through.
 */
export function isShareGroupUnchanged(
  snapshot: ShareGroupSnapshotEntry[],
  fresh: ShareGroupSnapshotEntry[],
): boolean {
  if (fresh.length !== snapshot.length) return false;
  const byId = new Map(snapshot.map(item => [item.id, item] as const));
  return fresh.every(entry => {
    const prev = byId.get(entry.id);
    return prev !== undefined && prev.position === entry.position && (prev.batchId ?? null) === (entry.batchId ?? null);
  });
}

export async function listPendingShares(): Promise<PendingShare[]> {
  const db = await openDb();
  try {
    const raw: Array<Record<string, unknown>> = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const request = store.getAll();
      let rows: Array<Record<string, unknown>> = [];
      request.onsuccess = () => {
        rows = (request.result ?? []) as Array<Record<string, unknown>>;
        const visible = rows.filter(entry => !isDiscardTombstone(entry));
        const groups = assignGroupIds(visible);
        const grouped = new Map<string, Array<Record<string, unknown>>>();
        const replacements = new Map<Record<string, unknown>, Record<string, unknown>>();
        for (const row of visible) {
          const groupId = groups.get(row)!;
          const siblings = grouped.get(groupId) ?? [];
          siblings.push(row);
          grouped.set(groupId, siblings);
        }
        for (const [groupId, siblings] of grouped) {
          // Previously stashed shares can exceed the API's 200-file batch
          // limit. Repair them atomically before returning a reviewable queue;
          // this also recovers a group whose count/positions stayed oversized
          // after a discard. Never renumber a group whose batch has started.
          const oversized = siblings.length > MAX_BATCH_FILES || siblings.some(row =>
            (typeof row.expectedCount === "number" && row.expectedCount > MAX_BATCH_FILES) ||
            (typeof row.position === "number" && row.position >= MAX_BATCH_FILES));
          if (!oversized || siblings.some(row => typeof row.batchId === "string" && row.batchId)) continue;
          const ordered = [...siblings].sort((a, b) => {
            const positionA = typeof a.position === "number" ? a.position : 0;
            const positionB = typeof b.position === "number" ? b.position : 0;
            if (positionA !== positionB) return positionA - positionB;
            const timeA = typeof a.receivedAt === "string" ? a.receivedAt : "";
            const timeB = typeof b.receivedAt === "string" ? b.receivedAt : "";
            return timeA.localeCompare(timeB) || String(a.id).localeCompare(String(b.id));
          });
          ordered.forEach((row, index) => {
            const part = Math.floor(index / MAX_BATCH_FILES);
            const updated = {
              ...row,
              groupId: part === 0 ? groupId : `${groupId}:part:${part}`,
              position: index % MAX_BATCH_FILES,
              expectedCount: Math.min(MAX_BATCH_FILES, ordered.length - part * MAX_BATCH_FILES),
            };
            store.put(updated);
            replacements.set(row, updated);
          });
        }
        if (replacements.size > 0) rows = rows.map(row => replacements.get(row) ?? row);
      };
      request.onerror = () => reject(request.error);
      tx.oncomplete = () => resolve(rows);
      tx.onerror = () => reject(tx.error);
    });
    const visible = raw.filter(entry => !isDiscardTombstone(entry));
    const groups = assignGroupIds(visible);
    return visible.map(entry => normalizeEntry(entry, groups.get(entry)!)).sort(sortShares);
  } finally {
    db.close();
  }
}

async function mutateEntry(id: string, patch: Partial<PendingShare>): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const get = store.get(id);
      get.onsuccess = () => {
        const current = get.result as Record<string, unknown> | undefined;
        if (!current) {
          // Already removed (for example saved in another tab); treat as done.
          return;
        }
        store.put({ ...current, ...patch, id });
      };
      get.onerror = () => reject(get.error);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function setPendingShareBatchId(groupId: string, batchId: string): Promise<number> {
  const db = await openDb();
  try {
    return await new Promise<number>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const request = store.getAll();
      let matched = 0;
      request.onsuccess = () => {
        const rows = (request.result ?? []) as Array<Record<string, unknown>>;
        const groups = assignGroupIds(rows);
        for (const row of rows) {
          if (groups.get(row) === groupId) {
            // Persist the derived legacy membership together with the batch so
            // a later service-worker row cannot be clustered into a committed
            // group on the next read.
            store.put({ ...row, groupId, batchId });
            matched += 1;
          }
        }
      };
      request.onerror = () => reject(request.error);
      tx.oncomplete = () => resolve(matched);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function setPendingShareStatus(id: string, status: PendingShareStatus, lastError?: string): Promise<void> {
  await mutateEntry(id, { status, ...(lastError !== undefined ? { lastError } : { lastError: undefined }) } as Partial<PendingShare>);
}

export type PendingShareBatchClaim =
  | { status: "claimed" }
  | { status: "already"; batchId: string }
  | { status: "missing" }
  | { status: "changed" };

/**
 * Assign a batch id to a group only when none is stored yet, in a single
 * transaction. Without Web Locks two tabs can each create a server batch for
 * the same group; persisting last-writer-wins would split one story across
 * batches. The loser reuses the winner's id instead (its own server batch
 * stays empty, which is harmless), and rows missing the id converge onto the
 * winner so a group can never stay half-assigned.
 *
 * When `snapshot` is given, the group's ids, positions, and batch ids are
 * compared inside the same transaction: a reorder (or discard, or another
 * tab's upload start) after the caller reconciled — including across the
 * `createUploadBatch` network await — refuses the write (`"changed"`) so the
 * caller refreshes and requires another review instead of uploading a stale
 * order. The check runs before any convergence write, so even the
 * already-claimed path cannot paper over a stale snapshot.
 */
export async function claimPendingShareBatchId(
  groupId: string,
  batchId: string,
  snapshot?: ShareGroupSnapshotEntry[],
): Promise<PendingShareBatchClaim> {
  const db = await openDb();
  try {
    return await new Promise<PendingShareBatchClaim>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const request = store.getAll();
      let outcome: PendingShareBatchClaim = { status: "missing" };
      request.onsuccess = () => {
        const rows = (request.result ?? []) as Array<Record<string, unknown>>;
        const groups = assignGroupIds(rows);
        const inGroup = rows.filter(row => groups.get(row) === groupId);
        if (inGroup.length === 0) return;
        if (snapshot && !isShareGroupUnchanged(snapshot, snapshotOfRows(inGroup))) {
          outcome = { status: "changed" };
          return;
        }
        const existing = inGroup
          .map(row => (typeof row.batchId === "string" && row.batchId ? row.batchId : null))
          .find((id): id is string => id !== null) ?? null;
        if (existing) {
          for (const row of inGroup) {
            store.put({ ...row, groupId, batchId: existing });
          }
          outcome = { status: "already", batchId: existing };
          return;
        }
        // Legacy groups are derived from receipt-time proximity until this
        // point. Materialize the membership before the batch can upload so a
        // later legacy row cannot be clustered into this committed group.
        for (const row of inGroup) store.put({ ...row, groupId, batchId });
        outcome = { status: "claimed" };
      };
      request.onerror = () => reject(request.error);
      tx.oncomplete = () => resolve(outcome);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export type PendingShareBatchClaimRequest = {
  groupId: string;
  batchId: string;
  snapshot?: ShareGroupSnapshotEntry[] | undefined;
};

/**
 * Claim batch ids for many groups in a single readwrite transaction.
 *
 * Each per-group `claimPendingShareBatchId` call runs its own `getAll()`,
 * which clones every remaining row (including screenshot blobs). For a
 * native share split into many 200-file groups, calling it once per group
 * repeats that full-store clone per group. This bulk variant runs one
 * `getAll()` + one legacy-cluster pass for all groups, then applies the same
 * per-group snapshot check and converge-or-assign write as the single-group
 * version. Legacy groups still resolve through the shared cluster map, so
 * the legacy fallback is preserved.
 */
export async function claimPendingShareBatchIds(
  requests: PendingShareBatchClaimRequest[],
): Promise<Map<string, PendingShareBatchClaim>> {
  const empty = new Map<string, PendingShareBatchClaim>();
  if (requests.length === 0) return empty;
  const byGroup = new Map<string, PendingShareBatchClaimRequest>();
  for (const request of requests) byGroup.set(request.groupId, request);
  const db = await openDb();
  try {
    return await new Promise<Map<string, PendingShareBatchClaim>>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const request = store.getAll();
      let outcomes = new Map<string, PendingShareBatchClaim>();
      request.onsuccess = () => {
        const rows = (request.result ?? []) as Array<Record<string, unknown>>;
        const groups = assignGroupIds(rows);
        const rowsByGroup = new Map<string, Array<Record<string, unknown>>>();
        for (const row of rows) {
          const groupId = groups.get(row)!;
          if (!byGroup.has(groupId)) continue;
          const list = rowsByGroup.get(groupId) ?? [];
          list.push(row);
          rowsByGroup.set(groupId, list);
        }
        const next = new Map<string, PendingShareBatchClaim>();
        for (const [groupId, claim] of byGroup) {
          const inGroup = rowsByGroup.get(groupId) ?? [];
          if (inGroup.length === 0) {
            next.set(groupId, { status: "missing" });
            continue;
          }
          if (claim.snapshot && !isShareGroupUnchanged(claim.snapshot, snapshotOfRows(inGroup))) {
            next.set(groupId, { status: "changed" });
            continue;
          }
          const existing = inGroup
            .map(row => (typeof row.batchId === "string" && row.batchId ? row.batchId : null))
            .find((id): id is string => id !== null) ?? null;
          if (existing) {
            for (const row of inGroup) {
              store.put({ ...row, groupId, batchId: existing });
            }
            next.set(groupId, { status: "already", batchId: existing });
            continue;
          }
          // Freeze legacy membership before the batch starts. Without an
          // explicit id, a later service-worker row within the legacy receipt
          // window would join this committed group and inherit its positions.
          for (const row of inGroup) store.put({ ...row, groupId, batchId: claim.batchId });
          next.set(groupId, { status: "claimed" });
        }
        outcomes = next;
      };
      request.onerror = () => reject(request.error);
      tx.oncomplete = () => resolve(outcomes);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export type PendingShareUploadClaim =
  | { status: "claimed"; entry: PendingShare; claimId: string }
  | { status: "missing" }
  | { status: "busy" };

/**
 * Atomically claim a single file for upload, closing the discard-vs-upload
 * time-of-check race that `hasPendingShare` + network cannot: the existence
 * check and the uploading mark happen in one IndexedDB transaction, and the
 * discard path (`removePendingShareIfIdle`) runs in one transaction that
 * refuses to delete a claimed row — even an expired one, since expiry proves
 * only that the heartbeat stopped, not that the request stopped. Either the
 * discard deletes first and this claim reports `"missing"`, or this claim
 * wins and a concurrent discard reports `"uploading"` and leaves the row
 * alone. `"busy"` means another tab already claimed the same file and its
 * lease is still live; the caller must skip it instead of sending a duplicate
 * upload at the same batch position. A lease allows a later tab to recover a
 * row after its owner crashes (the duplicate is harmless via server
 * content-hash deduplication). While uploading, the owner renews the lease;
 * all claim mutations compare the unique claim id so an expired owner cannot
 * release/delete a replacement owner's claim.
 */
const UPLOAD_CLAIM_LEASE_MS = 5 * 60_000;

export async function claimPendingShareForUpload(id: string): Promise<PendingShareUploadClaim> {
  const db = await openDb();
  try {
    return await new Promise<PendingShareUploadClaim>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      let outcome: PendingShareUploadClaim = { status: "missing" };
      const request = store.get(id);
      request.onsuccess = () => {
        const row = request.result as Record<string, unknown> | undefined;
        if (!row || isDiscardTombstone(row)) return;
        const explicit = explicitGroupId(row);
        if (explicit) {
          // Fast path: rows with an explicit group id carry their own group,
          // so claim with a single keyed get + put. Scanning the whole store
          // here would make uploading N files cost O(N^2) reads/clones.
          if (row.uploading === true && typeof row.uploadClaimExpiresAt === "number" && row.uploadClaimExpiresAt > Date.now()) {
            outcome = { status: "busy" };
            return;
          }
          const claimId = crypto.randomUUID();
          const updated = { ...row, uploading: true, uploadClaimId: claimId, uploadClaimExpiresAt: Date.now() + UPLOAD_CLAIM_LEASE_MS };
          store.put(updated);
          outcome = { status: "claimed", entry: normalizeEntry(updated, explicit), claimId };
          return;
        }
        // Legacy v1 rows carry no group id, so the cluster key depends on
        // every row's receipt time. Fall back to a full scan exactly like
        // listPendingShares; a lone keyed read would derive a different
        // `legacy:<timestamp>` key than the cluster it belongs to.
        const allRequest = store.getAll();
        allRequest.onsuccess = () => {
          const rows = (allRequest.result ?? []) as Array<Record<string, unknown>>;
          const groups = assignGroupIds(rows);
          const target = rows.find(entry => String(entry.id) === id);
          if (!target || isDiscardTombstone(target)) return;
          if (target.uploading === true && typeof target.uploadClaimExpiresAt === "number" && target.uploadClaimExpiresAt > Date.now()) {
            outcome = { status: "busy" };
            return;
          }
          const claimId = crypto.randomUUID();
          const updated = { ...target, uploading: true, uploadClaimId: claimId, uploadClaimExpiresAt: Date.now() + UPLOAD_CLAIM_LEASE_MS };
          store.put(updated);
          outcome = { status: "claimed", entry: normalizeEntry(updated, groups.get(target)!), claimId };
        };
        allRequest.onerror = () => reject(allRequest.error);
      };
      request.onerror = () => reject(request.error);
      tx.oncomplete = () => resolve(outcome);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** Renew the caller's upload lease while its request is still in flight. */
export async function renewPendingShareUploadClaim(id: string, claimId: string): Promise<boolean> {
  const db = await openDb();
  try {
    return await new Promise<boolean>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const request = store.get(id);
      let renewed = false;
      request.onsuccess = () => {
        const row = request.result as Record<string, unknown> | undefined;
        if (!row || row.uploadClaimId !== claimId || row.uploading !== true) return;
        store.put({ ...row, uploadClaimExpiresAt: Date.now() + UPLOAD_CLAIM_LEASE_MS });
        renewed = true;
      };
      request.onerror = () => reject(request.error);
      tx.oncomplete = () => resolve(renewed);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function releasePendingShareUploadClaim(id: string, claimId: string): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const request = store.get(id);
      request.onsuccess = () => {
        const row = request.result as Record<string, unknown> | undefined;
        if (row && row.uploading === true && row.uploadClaimId === claimId) {
          store.put({ ...row, uploading: false, uploadClaimId: undefined, uploadClaimExpiresAt: undefined });
        }
      };
      request.onerror = () => reject(request.error);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** Delete a row only if the caller still owns its active upload claim. */
export async function removePendingShareForUpload(id: string, claimId: string): Promise<boolean> {
  const db = await openDb();
  try {
    return await new Promise<boolean>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const request = store.get(id);
      let removed = false;
      request.onsuccess = () => {
        const row = request.result as Record<string, unknown> | undefined;
        if (!row || row.uploadClaimId !== claimId || row.uploading !== true) return;
        store.delete(id);
        removed = true;
      };
      request.onerror = () => reject(request.error);
      tx.oncomplete = () => resolve(removed);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export type PendingShareDiscardOutcome = "deleted" | "missing" | "uploading";

/**
 * Delete a row only when no tab has an unexpired upload claim, in a single
 * transaction. A concurrent `claimPendingShareForUpload` either deletes first
 * (claim reports `"missing"`) or claims first (this reports `"uploading"` and
 * keeps the row). Callers must refresh on `"uploading"` instead of assuming
 * the discard went through.
 *
 * Expired claims can be discarded so a crashed tab does not strand the file.
 * Since the request may still be running in a suspended tab, retain a small
 * discard tombstone (with the screenshot bytes and metadata removed). A late
 * successful owner uses it to remove a newly-created server capture; keeping
 * the tombstone also avoids confusing that cleanup with a concurrent retry.
 */
export async function removePendingShareIfIdle(id: string): Promise<PendingShareDiscardOutcome> {
  const db = await openDb();
  try {
    return await new Promise<PendingShareDiscardOutcome>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const request = store.get(id);
      let outcome: PendingShareDiscardOutcome = "missing";
      request.onsuccess = () => {
        const row = request.result as Record<string, unknown> | undefined;
        if (!row) return;
        const claimIsActive = row.uploading === true &&
          typeof row.uploadClaimExpiresAt === "number" && row.uploadClaimExpiresAt > Date.now();
        if (claimIsActive) {
          outcome = "uploading";
          return;
        }
        if (row.uploading === true) {
          store.put({ id: `${DISCARD_TOMBSTONE_PREFIX}${id}`, discardTombstone: true, discardedId: id, requestedAt: Date.now() });
        }
        store.delete(id);
        outcome = "deleted";
      };
      request.onerror = () => reject(request.error);
      tx.oncomplete = () => resolve(outcome);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/**
 * Split a legacy-derived group into two explicit sets at a user-chosen
 * boundary: `keepIds` stay in the first set, the rest form the second.
 * Time proximity cannot prove two files came from one share, so uncertain
 * legacy rows stay reviewable and splittable instead of being committed to a
 * single batch automatically. Both parts are numbered from zero with their
 * own expected counts.
 *
 * The `snapshot` pins the reviewed membership and order: it is checked inside
 * the write transaction, so a split computed before the lock never applies a
 * stale boundary when another tab discarded, reordered, or started uploading
 * rows meanwhile. Numbering follows snapshot (reviewed) order, not IndexedDB
 * `getAll()` key order, which can differ after a reorder and would otherwise
 * reverse a confirmed story. The write is refused (`"changed"`) when the
 * group is gone, degenerate, already uploading, or not legacy-derived.
 * Suffix ids keep the first part sorted before the second.
 */
export async function splitPendingShareGroup(
  groupId: string,
  keepIds: string[],
  snapshot: ShareGroupSnapshotEntry[],
): Promise<"ok" | "changed"> {
  const db = await openDb();
  try {
    return await new Promise<"ok" | "changed">((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const request = store.getAll();
      let outcome: "ok" | "changed" = "ok";
      request.onsuccess = () => {
        const rows = (request.result ?? []) as Array<Record<string, unknown>>;
        const groups = assignGroupIds(rows);
        const inGroup = rows.filter(row => groups.get(row) === groupId);
        if (inGroup.length === 0) {
          outcome = "changed";
          return;
        }
        // An explicit group id is the share's true identity: only
        // proximity-guessed legacy sets may be split.
        if (!groupId.startsWith("legacy:")) {
          outcome = "changed";
          return;
        }
        if (!isShareGroupUnchanged(snapshot, snapshotOfRows(inGroup))) {
          outcome = "changed";
          return;
        }
        const keep = new Set(keepIds);
        const byId = new Map(inGroup.map(row => [String(row.id), row] as const));
        const first: Array<Record<string, unknown>> = [];
        const rest: Array<Record<string, unknown>> = [];
        for (const entry of snapshot) {
          const row = byId.get(entry.id);
          if (!row) continue;
          (keep.has(entry.id) ? first : rest).push(row);
        }
        if (first.length === 0 || rest.length === 0) {
          outcome = "changed";
          return;
        }
        if (inGroup.some(row => typeof row.batchId === "string" && row.batchId)) {
          outcome = "changed";
          return;
        }
        const firstId = `${groupId}/1`;
        const restId = `${groupId}/2`;
        first.forEach((row, index) => {
          store.put({ ...row, groupId: firstId, position: index, expectedCount: first.length });
        });
        rest.forEach((row, index) => {
          store.put({ ...row, groupId: restId, position: index, expectedCount: rest.length });
        });
      };
      request.onerror = () => reject(request.error);
      tx.oncomplete = () => resolve(outcome);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

function snapshotOfRows(rows: Array<Record<string, unknown>>): ShareGroupSnapshotEntry[] {
  return rows.map(row => ({
    id: String(row.id),
    position: typeof row.position === "number" && Number.isInteger(row.position) && row.position >= 0 ? row.position : 0,
    batchId: typeof row.batchId === "string" && row.batchId ? row.batchId : null,
  }));
}

/**
 * Single-transaction reorder: the group is re-read inside the same readwrite
 * transaction that persists the new order, so two tabs racing a reorder or an
 * upload cannot interleave a stale write. With a snapshot, the write is
 * skipped (`"changed"`) when rows were added, removed, moved, or assigned to
 * an upload batch since the caller read them — in particular a batch id
 * appearing after the snapshot means another tab may already have uploaded at
 * these positions, so overwriting them is unsafe.
 */
async function reorderGroup(
  groupId: string,
  orderedIds: string[],
  snapshot: ShareGroupSnapshotEntry[] | null,
): Promise<"ok" | "changed"> {
  const db = await openDb();
  try {
    return await new Promise<"ok" | "changed">((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const request = store.getAll();
      let outcome: "ok" | "changed" = "ok";
      request.onsuccess = () => {
        const rows = (request.result ?? []) as Array<Record<string, unknown>>;
        const groups = assignGroupIds(rows);
        const inGroup = rows.filter(row => groups.get(row) === groupId);
        if (snapshot && !isShareGroupUnchanged(snapshot, snapshotOfRows(inGroup))) {
          outcome = "changed";
          return;
        }
        const order = new Map(orderedIds.map((id, index) => [id, index] as const));
        // Preserve the group's existing position slots instead of renumbering
        // from zero: a slot already taken by an uploaded (and therefore
        // removed) capture must never be handed to another file, or a retry
        // would reuse a taken batch position after a reload.
        const slots = resolvePositionSlots(inGroup.map(row => row.position), inGroup.length);
        const ranked = [...inGroup].sort(
          (a, b) => (order.get(String(a.id)) ?? Number.MAX_SAFE_INTEGER) - (order.get(String(b.id)) ?? Number.MAX_SAFE_INTEGER),
        );
        const expectedCount = Math.max(
          ...inGroup.map(row => (typeof row.expectedCount === "number" && Number.isInteger(row.expectedCount) && row.expectedCount >= 1 ? row.expectedCount : 0)),
          orderedIds.length,
          (slots[slots.length - 1] ?? -1) + 1,
          1,
        );
        ranked.forEach((row, index) => {
          store.put({ ...row, position: slots[index] ?? index, expectedCount });
        });
      };
      request.onerror = () => reject(request.error);
      tx.oncomplete = () => resolve(outcome);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function reorderPendingShareGroup(groupId: string, orderedIds: string[]): Promise<void> {
  await reorderGroup(groupId, orderedIds, null);
}

export async function reorderPendingShareGroupIfUnchanged(
  groupId: string,
  orderedIds: string[],
  snapshot: ShareGroupSnapshotEntry[],
): Promise<"ok" | "changed"> {
  return reorderGroup(groupId, orderedIds, snapshot);
}

export async function hasPendingShare(id: string): Promise<boolean> {
  const db = await openDb();
  try {
    const found = await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const request = tx.objectStore(STORE).get(id);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return found !== undefined;
  } finally {
    db.close();
  }
}

/** True while a late upload may still need to compensate for a confirmed discard. */
export async function isPendingShareDiscardRequested(id: string): Promise<boolean> {
  const db = await openDb();
  try {
    return await new Promise<boolean>((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const request = tx.objectStore(STORE).get(`${DISCARD_TOMBSTONE_PREFIX}${id}`);
      request.onsuccess = () => resolve(request.result !== undefined);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

/** Clear a discard tombstone after its late upload observed it and compensated. Best-effort. */
export async function clearPendingShareDiscard(id: string): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(`${DISCARD_TOMBSTONE_PREFIX}${id}`);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

// No age-based pruning of discard tombstones by design: a tombstone must
// outlive any suspended upload that could still complete and check it. Age
// cannot prove such an upload is dead (a tab can stay suspended arbitrarily
// long and resume), and deleting the tombstone first would turn a
// discard-then-compensate case into a silent orphaned server capture.
// Tombstones carry no screenshot bytes, only ids and a timestamp, and are
// created only when discarding over an expired claim, so retention cost is
// negligible next to the correctness risk of expiry.

export async function removePendingShare(id: string): Promise<void> {  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function removePendingShares(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      for (const id of ids) store.delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

// Kept to avoid a hard crash if an older bundle still calls it. It no longer
// clears storage: use listPendingShares + removePendingShare instead.
export async function takePendingShares(): Promise<PendingShare[]> {
  return listPendingShares();
}
