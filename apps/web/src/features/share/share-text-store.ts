/* IndexedDB bridge for text/URL shares received through the Web Share Target.
 * The service worker stashes shared text here before redirecting to /share,
 * so it survives the login redirect when the user is signed out.
 *
 * A separate database from the image queue is used on purpose: image rows
 * assume a `blob` field and the share page validates every row as a file.
 * Mixing text rows into that store would break existing upload logic.
 *
 * Safety rule: entries stay in IndexedDB until the server confirms the text
 * capture (or the same idempotency key is confirmed as a duplicate). The
 * Share page deletes by id only after a confirmed response, so a lost
 * connection or a closed app never drops shared text.
 */

export type PendingSharedTextStatus = "pending" | "failed";

export type PendingSharedText = {
  id: string;
  textContent: string;
  sourceType: string | null;
  sourceTitle: string | null;
  sourceUrl: string | null;
  receivedAt: string;
  status: PendingSharedTextStatus;
  uploading: boolean;
  uploadClaimId?: string | undefined;
  uploadClaimExpiresAt?: number | undefined;
  lastError?: string | undefined;
};

export type SharedTextRaw = {
  title?: string | null | undefined;
  text?: string | null | undefined;
  url?: string | null | undefined;
};

export type SharedTextInput = {
  textContent: string;
  sourceType: string | null;
  sourceTitle: string | null;
  sourceUrl: string | null;
};

const DB_NAME = "wordkeep-share-text";
const STORE = "pending";
const DISCARD_TOMBSTONE_PREFIX = "__wordkeep-discard-text__:";
const DB_VERSION = 1;

function canParseUrl(value: string): boolean {
  try {
    if (typeof URL !== "undefined" && typeof (URL as unknown as { canParse?: unknown }).canParse === "function") {
      return (URL as unknown as { canParse: (value: string) => boolean }).canParse(value);
    }
    new URL(value);
    return true;
  } catch {
    return false;
  }
}

const HTTP_URL_PATTERN = /^https?:\/\//i;
const URL_TRAILING_PUNCTUATION = /[)"'.,;:!?]+$/;

function validSharedHttpUrl(value: string): string | null {
  const trimmed = value.trim();
  // Prefer the punctuation-trimmed candidate: share sheets often append a
  // sentence period or a closing bracket after the link.
  for (const candidate of [trimmed.replace(URL_TRAILING_PUNCTUATION, ""), trimmed]) {
    if (candidate && candidate.length <= 2_000 && HTTP_URL_PATTERN.test(candidate) && canParseUrl(candidate)) return candidate;
  }
  return null;
}

/**
 * Android's share system has no URL field; senders put the link inside `text`
 * (Chrome can join title, text, and url). Pull out a link that sits on its own
 * line or at the end of the text, while leaving inline links in selected prose
 * alone. Mirrors the service-worker copy in `apps/web/public/sw.js`.
 */
function splitSharedTextUrl(text: string): { text: string; url: string | null } {
  if (!text) return { text, url: null };
  const lines = text.split(/\r?\n/);

  // A URL on its own line wins even when extra metadata follows it.
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index] ?? "";
    if (!line.trim()) continue;
    const url = validSharedHttpUrl(line);
    if (url) {
      const remaining = [...lines.slice(0, index), ...lines.slice(index + 1)].join("\n").trim();
      return { text: remaining, url };
    }
  }

  // Some senders append the link with a space on the final line.
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index] ?? "";
    if (!line.trim()) continue;
    const match = line.match(/(?:^|\s)(https?:\/\/[^\s<>"']+)$/i);
    if (match) {
      const token = match[1] ?? "";
      const url = validSharedHttpUrl(token);
      if (url) {
        const start = line.lastIndexOf(token);
        const next = [...lines];
        next[index] = line.slice(0, start).trimEnd();
        return { text: next.join("\n").trim(), url };
      }
    }
    break;
  }

  return { text, url: null };
}

/**
 * Map raw share-target fields to a text-capture payload.
 * Mirrors the service-worker copy in `apps/web/public/sw.js`; keep the two
 * in sync when the rules change.
 *
 * - Text wins as the body; a separate URL becomes `sourceUrl`.
 * - On Android the URL field is empty, so a link on its own line or at the end
 *   of the text moves to `sourceUrl` and leaves the selected text clean.
 * - URL-only shares use the URL as the body and as `sourceUrl`.
 * - Title-only shares use the title as the body to avoid losing the share.
 * - The body is never truncated here: over-long payloads surface as a
 *   validation error on /share instead of silently losing words.
 */
export function buildSharedTextInput(raw: SharedTextRaw): SharedTextInput | null {
  const rawTitle = (raw.title ?? "").trim();
  const rawText = (raw.text ?? "").trim();
  const rawUrl = (raw.url ?? "").trim();
  if (!rawTitle && !rawText && !rawUrl) return null;

  const validUrl = rawUrl && rawUrl.length <= 2_000 && canParseUrl(rawUrl) ? rawUrl : null;
  const sourceTitle = rawTitle ? rawTitle.slice(0, 500) : null;

  if (rawText) {
    // A separate URL is authoritative; otherwise recover the link Android
    // put inside the text. If stripping leaves no body, keep the link as the
    // body so a link-only share is not lost.
    const split = validUrl ? { text: rawText, url: null } : splitSharedTextUrl(rawText);
    if (split.text) {
      return {
        textContent: split.text,
        sourceType: "shared",
        sourceTitle,
        sourceUrl: validUrl ?? split.url,
      };
    }
    if (split.url) {
      return {
        textContent: split.url,
        sourceType: "shared",
        sourceTitle,
        sourceUrl: split.url,
      };
    }
    return {
      textContent: rawText,
      sourceType: "shared",
      sourceTitle,
      sourceUrl: validUrl,
    };
  }
  if (rawUrl) {
    return {
      textContent: rawUrl,
      sourceType: "shared",
      sourceTitle,
      sourceUrl: validUrl,
    };
  }
  return {
    textContent: rawTitle,
    sourceType: "shared",
    sourceTitle: null,
    sourceUrl: null,
  };
}

export function validateSharedTextInput(input: SharedTextInput): string | null {
  if (!input.textContent.trim()) return "Shared text is empty.";
  if (input.textContent.length > 10_000) return "Shared text exceeds the 10,000 character limit. Copy it manually via Add text.";
  if (input.sourceTitle && input.sourceTitle.length > 500) return "Shared title is too long.";
  if (input.sourceUrl && (input.sourceUrl.length > 2_000 || !canParseUrl(input.sourceUrl))) return "Shared link is not a valid URL.";
  return null;
}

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
  return openAtVersion(DB_VERSION).catch((error) => {
    if (isVersionError(error)) return openAtVersion(undefined);
    throw error;
  });
}

function normalizeEntry(raw: Record<string, unknown>): PendingSharedText {
  return {
    id: typeof raw.id === "string" ? raw.id : crypto.randomUUID(),
    textContent: typeof raw.textContent === "string" ? raw.textContent : "",
    sourceType: typeof raw.sourceType === "string" ? raw.sourceType : null,
    sourceTitle: typeof raw.sourceTitle === "string" ? raw.sourceTitle : null,
    sourceUrl: typeof raw.sourceUrl === "string" ? raw.sourceUrl : null,
    receivedAt: typeof raw.receivedAt === "string" ? raw.receivedAt : new Date().toISOString(),
    status: raw.status === "failed" ? "failed" : "pending",
    uploading: raw.uploading === true,
    ...(typeof raw.uploadClaimId === "string" ? { uploadClaimId: raw.uploadClaimId } : {}),
    ...(typeof raw.uploadClaimExpiresAt === "number" ? { uploadClaimExpiresAt: raw.uploadClaimExpiresAt } : {}),
    ...(typeof raw.lastError === "string" && raw.lastError ? { lastError: raw.lastError } : {}),
  };
}

function isDiscardTombstone(row: Record<string, unknown>): boolean {
  return row.discardTombstone === true;
}

export async function listPendingSharedTexts(): Promise<PendingSharedText[]> {
  const db = await openDb();
  try {
    const rows = await new Promise<Array<Record<string, unknown>>>((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const request = tx.objectStore(STORE).getAll();
      request.onsuccess = () => resolve((request.result ?? []) as Array<Record<string, unknown>>);
      request.onerror = () => reject(request.error);
    });
    return rows.filter(row => !isDiscardTombstone(row)).map(normalizeEntry).sort((a, b) => (a.receivedAt < b.receivedAt ? -1 : a.receivedAt > b.receivedAt ? 1 : a.id.localeCompare(b.id)));
  } finally {
    db.close();
  }
}

export async function removePendingSharedText(id: string): Promise<void> {
  const db = await openDb();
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

export async function setPendingSharedTextStatus(id: string, status: PendingSharedTextStatus, lastError?: string): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const get = store.get(id);
      get.onsuccess = () => {
        const current = get.result as Record<string, unknown> | undefined;
        if (!current) return;
        store.put({ ...current, status, ...(lastError !== undefined ? { lastError } : { lastError: undefined }), id });
      };
      get.onerror = () => reject(get.error);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export type PendingSharedTextUploadClaim =
  | { status: "claimed"; entry: PendingSharedText; claimId: string }
  | { status: "missing" }
  | { status: "busy" };

/**
 * Atomically claim a single text share for upload, closing the
 * discard-vs-save time-of-check race: the existence check and the uploading
 * mark happen in one IndexedDB transaction, and the discard path
 * (`removePendingSharedTextIfIdle`) runs in one transaction that refuses to
 * delete a claimed row. Either the discard deletes first and this claim
 * reports `"missing"`, or this claim wins and a concurrent discard reports
 * `"uploading"` and leaves the row alone. `"busy"` means another tab already
 * claimed the same text and its lease is still live; the caller must skip it.
 * A lease allows a later tab to recover a row after its owner crashes (the
 * duplicate is harmless via the server idempotency key). While saving, the
 * owner renews the lease; all claim mutations compare the unique claim id so
 * an expired owner cannot release/delete a replacement owner's claim.
 */
const UPLOAD_CLAIM_LEASE_MS = 5 * 60_000;

export async function claimPendingSharedTextForUpload(id: string): Promise<PendingSharedTextUploadClaim> {
  const db = await openDb();
  try {
    return await new Promise<PendingSharedTextUploadClaim>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      let outcome: PendingSharedTextUploadClaim = { status: "missing" };
      const request = store.get(id);
      request.onsuccess = () => {
        const row = request.result as Record<string, unknown> | undefined;
        if (!row || isDiscardTombstone(row)) return;
        if (row.uploading === true && typeof row.uploadClaimExpiresAt === "number" && row.uploadClaimExpiresAt > Date.now()) {
          outcome = { status: "busy" };
          return;
        }
        const claimId = crypto.randomUUID();
        const updated = { ...row, uploading: true, uploadClaimId: claimId, uploadClaimExpiresAt: Date.now() + UPLOAD_CLAIM_LEASE_MS };
        store.put(updated);
        outcome = { status: "claimed", entry: normalizeEntry(updated), claimId };
      };
      request.onerror = () => reject(request.error);
      tx.oncomplete = () => resolve(outcome);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** Renew the caller's save lease while its request is still in flight. */
export async function renewPendingSharedTextUploadClaim(id: string, claimId: string): Promise<boolean> {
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

export async function releasePendingSharedTextUploadClaim(id: string, claimId: string): Promise<void> {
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

/** Delete a row only if the caller still owns its active save claim. */
export async function removePendingSharedTextForUpload(id: string, claimId: string): Promise<boolean> {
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

export type PendingSharedTextDiscardOutcome = "deleted" | "missing" | "uploading";

/**
 * Delete a row only when no tab has an unexpired save claim, in a single
 * transaction. A concurrent `claimPendingSharedTextForUpload` either deletes
 * first (claim reports `"missing"`) or claims first (this reports
 * `"uploading"` and keeps the row). Callers must refresh on `"uploading"`
 * instead of assuming the discard went through.
 *
 * Expired claims can be discarded so a crashed tab does not strand the text.
 * Since the request may still be running in a suspended tab, retain a small
 * discard tombstone. A late successful owner uses it to remove a
 * newly-created server capture; keeping the tombstone also avoids confusing
 * that cleanup with a concurrent retry. A duplicate result must never trigger
 * a server delete, since it points at a pre-existing capture.
 */
export async function removePendingSharedTextIfIdle(id: string): Promise<PendingSharedTextDiscardOutcome> {
  const db = await openDb();
  try {
    return await new Promise<PendingSharedTextDiscardOutcome>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const request = store.get(id);
      let outcome: PendingSharedTextDiscardOutcome = "missing";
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

/** True while a late save may still need to compensate for a confirmed discard. */
export async function isPendingSharedTextDiscardRequested(id: string): Promise<boolean> {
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

/** Clear a discard tombstone after its late save observed it and compensated. Best-effort. */
export async function clearPendingSharedTextDiscard(id: string): Promise<void> {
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
