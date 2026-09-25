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
const SHARE_PATH = "/share";
// Stay at version 1: the store schema (keyPath "id") has never changed, and a
// version bump without a migration makes this worker's open() fail with
// VersionError while a page already runs at the higher version (or vice
// versa), dropping shares routed through the older context.
const SHARE_DB_VERSION = 1;
const MAX_BATCH_FILES = 200;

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

async function stashSharedFiles(formData) {
  const files = formData.getAll("image").filter((entry) => entry instanceof File && entry.size > 0);
  if (files.length === 0) return 0;
  const shareId = crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random());
  const receivedAt = new Date().toISOString();
  const db = await openShareDb();
  try {
    const stored = await Promise.all(files.map((file, position) => new Promise((resolve, reject) => {
      const part = Math.floor(position / MAX_BATCH_FILES);
      const entry = {
        id: (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random())),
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
          const count = await stashSharedFiles(await event.request.formData());
          return redirect(`?received=${count}`);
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
