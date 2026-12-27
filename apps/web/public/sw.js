/* Wordkeep service worker: installability, offline app shell, and Web Share Target.
 *
 * Privacy rules: never cache /api responses or capture media. Only the static
 * app shell (navigations) is cached so the installed app still opens offline.
 * Shared files are stashed in IndexedDB and uploaded by the /share page after
 * the user is authenticated.
 */

// Bumped from v1 after the skins migration: the old cached shell pointed at a
// bundle whose header still used toggleTheme, so installed/PWA clients served
// a stale "toggleTheme is not defined" app. Bumped to v3 with the Garden skin,
// v4 with the Studio skin/default, v5 with the Sakura skin, v6 with the
// per-skin manifests and install icons so a cached shell cannot keep pointing
// at the old Studio identity, v7 to precache those manifests for offline
// installs, v8 when the Garden skin was retired, v9 when Album became the
// default skin, v10 when Editorial retired and Broadsheet took its place,
// and v11 when Studio and Midnight retired and Claude took their place.
// v12 ships PDF import, whose dialog and pdf.js worker chunk must not be
// served stale from the v11 shell.
// v13 ships the PDF import fixes: page uploads and the versioned pdf.js
// decoder assets (wasm/CMaps/fonts) must not be served from the v12 shell.
// Activation above deletes every cache whose key is not this version's.
const SHELL_CACHE = "wordkeep-shell-v13";
// Keep this list in sync with SKINS in src/features/theme/skins.ts and the
// manifest set written by scripts/generate-icons.py.
const SKIN_MANIFESTS = [
  "terminal", "album", "broadsheet", "claude", "cinema", "sakura",
].flatMap(skin => [`/manifests/${skin}-light.webmanifest`, `/manifests/${skin}-dark.webmanifest`]);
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
    caches.open(SHELL_CACHE)
      .then(async (cache) => {
        await cache.addAll(["/", "/index.html", "/manifest.webmanifest"]);
        // Tiny identity documents; keep every skin/register manifest available
        // offline. A single miss must not fail the whole shell precache.
        await Promise.allSettled(SKIN_MANIFESTS.map(path => cache.add(path)));
      })
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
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

/* ---- Review cards (Web Push) -------------------------------------------- */

const REVIEW_TAG = "wordkeep-review";
// Notifications are rendered by the OS and cannot follow a live theme switch;
// use the default Album install identity.
const NOTIFICATION_ICON = "/icons/pwa/wordkeep-album-light-192.png";

function actionLimit() {
  try {
    return typeof Notification !== "undefined" && typeof Notification.maxActions === "number"
      ? Notification.maxActions
      : 0;
  } catch {
    return 0;
  }
}

function readPushData(event) {
  if (!event.data) return null;
  try {
    const data = event.data.json();
    return data && typeof data === "object" ? data : null;
  } catch {
    return null;
  }
}

function reviewActions(phase) {
  const limit = actionLimit();
  if (limit <= 0) return undefined;
  if (phase === "hidden") return [{ action: "reveal", title: "Reveal meaning" }];
  const actions = [
    { action: "known", title: "Known" },
    { action: "still_learning", title: "Still learning" },
  ];
  // Chrome Android allows two. If a browser allows fewer, keep the revealable
  // pair the user explicitly asked for.
  return actions.slice(0, limit);
}

function baseNotificationOptions(data) {
  return {
    tag: data.tag || REVIEW_TAG,
    icon: NOTIFICATION_ICON,
    badge: NOTIFICATION_ICON,
    data,
    timestamp: Date.now(),
  };
}

async function showPushCard(data) {
  const isCard = data.type === "review-card";
  const options = {
    ...baseNotificationOptions(data),
    body: data.body || "From your archive",
    renotify: true,
    requireInteraction: isCard,
  };
  if (data.image) options.image = data.image;
  // Vague cards deliberately keep the lock screen content-free, so reveal and
  // rating happen after the app opens.
  const actions = isCard && !data.vague ? reviewActions("hidden") : undefined;
  if (actions) options.actions = actions;
  await self.registration.showNotification(data.title || "Wordkeep", options);
}

async function revealCard(data) {
  const options = {
    ...baseNotificationOptions(data),
    body: data.meaning || "No contextual meaning was recorded.",
    renotify: false,
    silent: true,
    requireInteraction: true,
  };
  if (data.image) options.image = data.image;
  const actions = reviewActions("revealed");
  if (actions) options.actions = actions;
  await self.registration.showNotification(data.title || "Wordkeep", options);
}

async function notifyOpenClients(message) {
  try {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) client.postMessage(message);
  } catch {
    // A missing client is normal; the next page load refetches everything.
  }
}

async function showResult(title, body, extra = {}) {
  await self.registration.showNotification(title, {
    body,
    tag: REVIEW_TAG,
    icon: NOTIFICATION_ICON,
    badge: NOTIFICATION_ICON,
    renotify: true,
    requireInteraction: false,
    ...extra,
  });
}

async function rateFromNotification(data, recognition) {
  if (!data.termId || !data.encounterId) {
    await showResult("Couldn't save this review", "Open Wordkeep and try again.");
    return;
  }
  try {
    const response = await fetch(`/api/v1/terms/${encodeURIComponent(data.termId)}/reviews`, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ encounterId: data.encounterId, recognition, note: null }),
    });
    if (response.ok) {
      await notifyOpenClients({ type: "wordkeep:review-saved", termId: data.termId, recognition });
      const name = data.vague ? "This word" : (data.title || "This word");
      await showResult("Saved", `${name} will rest for now.`);
      return;
    }
    if (response.status === 401) {
      await showResult("Open Wordkeep to sign in", "Your session expired, so this card was not saved.", { tag: "wordkeep-review-auth" });
      return;
    }
    await showResult("Couldn't save this review", "Open Wordkeep and try again.");
  } catch {
    await showResult("Couldn't save this review", "Check your connection, then open Wordkeep to try again.");
  }
}

async function openQuickSheet(rawUrl) {
  let target;
  try {
    target = new URL(rawUrl || "/review", self.location.origin).href;
  } catch {
    target = new URL("/review", self.location.origin).href;
  }
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const client of windows) {
    let sameOrigin = false;
    try {
      sameOrigin = new URL(client.url).origin === self.location.origin;
    } catch {
      sameOrigin = false;
    }
    if (!sameOrigin) continue;
    try {
      await client.focus();
    } catch {
      // Focus can be denied when another window owns the session.
    }
    if (typeof client.navigate === "function") {
      try {
        await client.navigate(target);
        return;
      } catch {
        // Fall back to a new window below.
      }
    }
    return;
  }
  await self.clients.openWindow(target);
}

self.addEventListener("push", (event) => {
  const data = readPushData(event);
  if (!data) return;
  event.waitUntil(showPushCard(data));
});

self.addEventListener("notificationclick", (event) => {
  const data = event.notification.data || {};
  const action = event.action;
  event.notification.close();

  if (action === "reveal") {
    event.waitUntil(data.vague ? openQuickSheet(data.url) : revealCard(data));
    return;
  }
  if (action === "known") {
    event.waitUntil(rateFromNotification(data, "known"));
    return;
  }
  if (action === "still_learning") {
    // The two-button lock screen can only carry the common path. "Still
    // learning" maps to the uncertain rating; the full scale lives in the
    // quick sheet behind a normal tap.
    event.waitUntil(rateFromNotification(data, "uncertain"));
    return;
  }
  event.waitUntil(openQuickSheet(data.url));
});

// Chrome may rotate a subscription. Re-register with the same VAPID key and
// hand the new endpoint to the API while the owner is still signed in.
self.addEventListener("pushsubscriptionchange", (event) => {
  const key = event.oldSubscription && event.oldSubscription.options
    ? event.oldSubscription.options.applicationServerKey
    : null;
  if (!key) return;
  event.waitUntil((async () => {
    try {
      const subscription = await self.registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: key,
      });
      const json = subscription.toJSON();
      if (!json.endpoint || !json.keys || !json.keys.p256dh || !json.keys.auth) return;
      await fetch("/api/v1/me/notifications/subscriptions", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          endpoint: json.endpoint,
          keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
          label: "Renewed subscription",
        }),
      });
    } catch {
      // The app repairs the subscription the next time it opens.
    }
  })());
});
