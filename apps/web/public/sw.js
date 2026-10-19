/* Wordkeep service worker: installability, offline app shell, and Web Share Target.
 *
 * Privacy rules: never cache /api responses or capture media. Only the static
 * app shell (navigations) is cached so the installed app still opens offline.
 * Shared files are stashed in IndexedDB and uploaded by the /share page after
 * the user is authenticated.
 */

const SHELL_CACHE = "wordkeep-shell-v1";
const SHARE_DB = "wordkeep-share";
const SHARE_STORE = "pending";
const SHARE_TEXT_DB = "wordkeep-share-text";
const SHARE_TEXT_STORE = "pending";
const SHARE_PATH = "/share";
// Stay at version 1: the store schema (keyPath "id") has never changed, and a
// version bump without a migration makes this worker's open() fail with
// VersionError while a page already runs at the higher version (or vice
// versa), dropping shares routed through the older context.
const SHARE_DB_VERSION = 1;
const MAX_BATCH_FILES = 200;

// The text share id is sent back as `clientRequestId`, which the API
// validates as a UUID. Older browsers without `crypto.randomUUID` must still
// queue a UUID-shaped id, otherwise every retry fails validation.
function generateShareId() {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  } catch {
    // Fall through to the manual v4 generator below.
  }
  let bytes;
  try {
    if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
      bytes = crypto.getRandomValues(new Uint8Array(16));
    } else {
      bytes = new Uint8Array(16);
      const time = Date.now();
      for (let i = 0; i < 16; i++) {
        bytes[i] = Math.floor(Math.random() * 256) ^ ((time >> ((i % 4) * 8)) & 0xff);
      }
    }
  } catch {
    bytes = new Uint8Array(16);
    const time = Date.now();
    for (let i = 0; i < 16; i++) {
      bytes[i] = Math.floor(Math.random() * 256) ^ ((time >> ((i % 4) * 8)) & 0xff);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function openShareDbAtVersion(version) {
  return new Promise((resolve, reject) => {
    const request = version === undefined ? indexedDB.open(SHARE_DB) : indexedDB.open(SHARE_DB, version);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(SHARE_STORE)) {
        request.result.createObjectStore(SHARE_STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function openShareDb() {
  // A database already upgraded by an interim rollout rejects open(..., 1)
  // with VersionError. Fall back to the stored version so the share is still
  // stashed instead of redirecting with ?received=0&error=stash.
  return openShareDbAtVersion(SHARE_DB_VERSION).catch((error) => {
    if (error && error.name === "VersionError") return openShareDbAtVersion(undefined);
    throw error;
  });
}

function openShareTextDbAtVersion(version) {
  return new Promise((resolve, reject) => {
    const request = version === undefined ? indexedDB.open(SHARE_TEXT_DB) : indexedDB.open(SHARE_TEXT_DB, version);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(SHARE_TEXT_STORE)) {
        request.result.createObjectStore(SHARE_TEXT_STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function openShareTextDb() {
  return openShareTextDbAtVersion(SHARE_DB_VERSION).catch((error) => {
    if (error && error.name === "VersionError") return openShareTextDbAtVersion(undefined);
    throw error;
  });
}

function canParseSharedUrl(value) {
  try {
    if (typeof URL !== "undefined" && typeof URL.canParse === "function") return URL.canParse(value);
    new URL(value);
    return true;
  } catch {
    return false;
  }
}

const HTTP_URL_PATTERN = /^https?:\/\//i;
const URL_TRAILING_PUNCTUATION = /[)"'.,;:!?]+$/;

function validSharedHttpUrl(value) {
  const trimmed = value.trim();
  // Prefer the punctuation-trimmed candidate: share sheets often append a
  // sentence period or a closing bracket after the link.
  for (const candidate of [trimmed.replace(URL_TRAILING_PUNCTUATION, ""), trimmed]) {
    if (candidate && candidate.length <= 2000 && HTTP_URL_PATTERN.test(candidate) && canParseSharedUrl(candidate)) return candidate;
  }
  return null;
}

// Android's share system has no URL field; senders put the link inside `text`
// (Chrome can join title, text, and url). Pull out a link that sits on its own
// line or at the end of the text, while leaving inline links in selected prose
// alone. Mirrors splitSharedTextUrl in src/features/share/share-text-store.ts.
function splitSharedTextUrl(text) {
  if (!text) return { text: text, url: null };
  const lines = text.split(/\r?\n/);

  // A URL on its own line wins even when extra metadata follows it.
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index] || "";
    if (!line.trim()) continue;
    const url = validSharedHttpUrl(line);
    if (url) {
      const remaining = [...lines.slice(0, index), ...lines.slice(index + 1)].join("\n").trim();
      return { text: remaining, url: url };
    }
  }

  // Some senders append the link with a space on the final line.
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index] || "";
    if (!line.trim()) continue;
    const match = line.match(/(?:^|\s)(https?:\/\/[^\s<>"']+)$/i);
    if (match) {
      const token = match[1] || "";
      const url = validSharedHttpUrl(token);
      if (url) {
        const start = line.lastIndexOf(token);
        const next = [...lines];
        next[index] = line.slice(0, start).trimEnd();
        return { text: next.join("\n").trim(), url: url };
      }
    }
    break;
  }

  return { text: text, url: null };
}

// Mirrors buildSharedTextInput in src/features/share/share-text-store.ts.
// Keep the two in sync: text wins as the body, URL-only uses the URL as the
// body, title-only uses the title so the share is never dropped silently.
// On Android the URL field is empty, so a link on its own line or at the end
// of the text moves to sourceUrl and leaves the selected text clean.
function buildSharedTextInput(rawTitle, rawText, rawUrl) {
  const title = (rawTitle || "").trim();
  const text = (rawText || "").trim();
  const url = (rawUrl || "").trim();
  if (!title && !text && !url) return null;
  const validUrl = url && url.length <= 2000 && canParseSharedUrl(url) ? url : null;
  const sourceTitle = title ? title.slice(0, 500) : null;
  if (text) {
    // A separate URL is authoritative; otherwise recover the link Android
    // put inside the text. If stripping leaves no body, keep the link as the
    // body so a link-only share is not lost.
    const split = validUrl ? { text: text, url: null } : splitSharedTextUrl(text);
    if (split.text) return { textContent: split.text, sourceType: "shared", sourceTitle, sourceUrl: validUrl ?? split.url };
    if (split.url) return { textContent: split.url, sourceType: "shared", sourceTitle, sourceUrl: split.url };
    return { textContent: text, sourceType: "shared", sourceTitle, sourceUrl: validUrl };
  }
  if (url) return { textContent: url, sourceType: "shared", sourceTitle, sourceUrl: validUrl };
  return { textContent: title, sourceType: "shared", sourceTitle: null, sourceUrl: null };
}

async function stashSharedText(formData) {
  const input = buildSharedTextInput(
    String(formData.get("title") || ""),
    String(formData.get("text") || ""),
    String(formData.get("url") || ""),
  );
  if (!input) return 0;
  const db = await openShareTextDb();
  try {
    const entry = {
      id: generateShareId(),
      textContent: input.textContent,
      sourceType: input.sourceType,
      sourceTitle: input.sourceTitle,
      sourceUrl: input.sourceUrl,
      receivedAt: new Date().toISOString(),
      status: "pending",
    };
    await new Promise((resolve, reject) => {
      const tx = db.transaction(SHARE_TEXT_STORE, "readwrite");
      tx.objectStore(SHARE_TEXT_STORE).put(entry);
      tx.oncomplete = () => resolve(entry);
      tx.onerror = () => reject(tx.error);
    });
    return 1;
  } finally {
    db.close();
  }
}

async function stashSharedFiles(formData) {
  const files = formData.getAll("image").filter((entry) => entry instanceof File && entry.size > 0);
  if (files.length === 0) return 0;
  const shareId = generateShareId();
  const receivedAt = new Date().toISOString();
  const db = await openShareDb();
  try {
    const stored = await Promise.all(files.map((file, position) => new Promise((resolve, reject) => {
      const part = Math.floor(position / MAX_BATCH_FILES);
      const entry = {
        id: generateShareId(),
        groupId: part === 0 ? shareId : `${shareId}:part:${part}`,
        position: position % MAX_BATCH_FILES,
        expectedCount: Math.min(MAX_BATCH_FILES, files.length - part * MAX_BATCH_FILES),
        batchId: null,
        status: "pending",
        name: file.name || "shared-image",
        type: file.type,
        blob: file,
        title: String(formData.get("title") || ""),
        text: String(formData.get("text") || ""),
        url: String(formData.get("url") || ""),
        receivedAt,
      };
      const tx = db.transaction(SHARE_STORE, "readwrite");
      tx.objectStore(SHARE_STORE).put(entry);
      tx.oncomplete = () => resolve(entry);
      tx.onerror = () => reject(tx.error);
    })));
    return stored.length;
  } finally {
    db.close();
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(["/", "/index.html", "/manifest.webmanifest"])).then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== SHELL_CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") void self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // Web Share Target: stash the posted files, then hand off to the /share page.
  if (url.pathname === SHARE_PATH && event.request.method === "POST") {
    event.respondWith(
      (async () => {
        const redirect = (query) => Response.redirect(new URL(`${SHARE_PATH}${query}`, self.location.origin).href, 303);
        try {
          const formData = await event.request.formData();
          const count = await stashSharedFiles(formData);
          if (count > 0) return redirect(`?received=${count}`);
          const textCount = await stashSharedText(formData);
          if (textCount > 0) return redirect("?received=0&sharedText=1");
          return redirect("?received=0");
        } catch {
          return redirect("?received=0&error=stash");
        }
      })(),
    );
    return;
  }

  // Never intercept API traffic, media, or non-GET requests.
  if (event.request.method !== "GET" || url.pathname.startsWith("/api/") || url.pathname.startsWith("/health")) return;

  // Navigations: network first so curation state is never stale; fall back to
  // the cached shell when offline.
  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          const copy = response.clone();
          void caches.open(SHELL_CACHE).then((cache) => cache.put("/index.html", copy));
          return response;
        })
        .catch(() => caches.match("/index.html")),
    );
  }
});
