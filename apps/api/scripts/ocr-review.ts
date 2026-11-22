import { timingSafeEqual } from "node:crypto";
import { and, asc, eq, isNotNull, sql } from "drizzle-orm";
import { getConfig } from "../src/config/env";
import { createDatabase } from "../src/db/client";
import { captures } from "../src/db/schema";
import { SharpImageProcessor } from "../src/infrastructure/image/sharp-image-processor";
import { S3ObjectStorage } from "../src/infrastructure/storage/s3-object-storage";
import {
  DrizzleCaptureRepository,
  type CaptureStatus,
  type CaptureWithCuration,
  type ContextSource,
  type OcrStatus,
  type UpdateCapture,
} from "../src/modules/captures/capture.repository";
import { CaptureService } from "../src/modules/captures/capture.service";

const DEFAULT_PORT = 4319;
const DEFAULT_QUEUE_LIMIT = 500;
const MAX_QUEUE_LIMIT = 500;
const MAX_TEXT_LENGTH = 10_000;
const MAX_BODY_LENGTH = 20_000;
const UNDO_WINDOW_MS = 60_000;
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ReviewOptions = {
  host: string;
  port: number;
  queueLimit: number;
  readOnly: boolean;
  token: string;
  help: boolean;
};

export type ReviewSnapshot = {
  id: string;
  contextText: string | null;
  contextSource: ContextSource | null;
  ocrStatus: OcrStatus;
  status: CaptureStatus;
  curatedAt: Date | null;
};

export type UndoUpdate = {
  contextText: string | null;
  contextSource: ContextSource | null;
  ocrStatus: OcrStatus;
  status: CaptureStatus;
  curatedAt: Date | null;
};

export type ReviewItem = {
  id: string;
  text: string;
  confidence: number | null;
  weakWords: number | null;
  source: string | null;
  uploadedAt: string;
  appUrl: string;
};

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

function valueFlag(argv: string[], name: string): string | undefined {
  const index = argv.indexOf(name);
  if (index < 0) return undefined;
  const value = argv[index + 1];
  if (!value || value.startsWith("--")) throw new Error(`${name} memerlukan nilai.`);
  return value;
}

function integerFlag(argv: string[], name: string, fallback: number, minimum: number, maximum: number): number {
  const raw = valueFlag(argv, name);
  if (raw === undefined) return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new Error(`${name} harus bilangan bulat ${minimum}-${maximum}.`);
  }
  return parsed;
}

function newToken(): string {
  return `${crypto.randomUUID().replaceAll("-", "")}${crypto.randomUUID().replaceAll("-", "")}`;
}

export function parseOptions(argv: string[], environment: Record<string, string | undefined>): ReviewOptions {
  const help = argv.includes("--help") || argv.includes("-h");
  const host = valueFlag(argv, "--host") ?? "127.0.0.1";
  if (!LOOPBACK_HOSTS.has(host)) {
    throw new Error("--host hanya boleh 127.0.0.1, localhost, atau ::1.");
  }
  const port = integerFlag(argv, "--port", DEFAULT_PORT, 1024, 65_535);
  const queueLimit = integerFlag(argv, "--queue", DEFAULT_QUEUE_LIMIT, 1, MAX_QUEUE_LIMIT);
  const readOnly = argv.includes("--read-only");
  const token = valueFlag(argv, "--token") ?? environment.OCR_REVIEW_TOKEN ?? newToken();
  if (token.length < 24) throw new Error("--token minimal 24 karakter.");
  return { host, port, queueLimit, readOnly, token, help };
}

/** True only while the capture is still an unaccepted OCR suggestion. */
export function canReviewCapture(
  capture: Pick<CaptureWithCuration, "kind" | "ocrStatus" | "ocrText" | "contextText">,
): boolean {
  return capture.kind === "image"
    && capture.ocrStatus === "suggested"
    && Boolean(capture.ocrText?.trim())
    && !capture.contextText?.trim();
}

export function normalizeReviewText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\r\n/g, "\n").trim();
  if (text.length === 0 || text.length > MAX_TEXT_LENGTH) return null;
  return text;
}

export function dismissPatch(capture: Pick<CaptureWithCuration, "status">): UpdateCapture {
  return {
    ocrStatus: "dismissed",
    ...(capture.status === "inbox" ? { status: "in_progress" as const } : {}),
  };
}

export function snapshotForUndo(capture: CaptureWithCuration): ReviewSnapshot {
  return {
    id: capture.id,
    contextText: capture.contextText,
    contextSource: capture.contextSource,
    ocrStatus: capture.ocrStatus,
    status: capture.status,
    curatedAt: capture.curatedAt,
  };
}

export function undoPatch(snapshot: ReviewSnapshot): UndoUpdate {
  return {
    contextText: snapshot.contextText,
    contextSource: snapshot.contextSource,
    ocrStatus: snapshot.ocrStatus,
    status: snapshot.status,
    curatedAt: snapshot.curatedAt,
  };
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: {
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (text.length > MAX_BODY_LENGTH) {
    throw new HttpError(413, "BODY_TOO_LARGE", "Body terlalu besar.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new HttpError(400, "INVALID_JSON", "Body harus JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new HttpError(400, "INVALID_JSON", "Body harus objek JSON.");
  }
  return parsed as Record<string, unknown>;
}

function requireUuid(value: unknown): string {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    throw new HttpError(400, "INVALID_ID", "Capture id tidak valid.");
  }
  return value;
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function displayHost(host: string): string {
  return host === "127.0.0.1" ? "localhost" : host;
}

function securityHeaders(): HeadersInit {
  return {
    "content-security-policy": "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "cache-control": "no-store",
  };
}

function renderPage(input: { token: string; appOrigin: string; readOnly: boolean; queueLimit: number }): string {
  return `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>OCR Review · Wordkeep</title>
<style>
:root{--paper:#f4f1e8;--ink:#12110f;--muted:#6b675e;--white:#fffdf6;--lime:#d7f56a;--pink:#ffc7d9;--soft:#e8e3d5;--shadow:6px 6px 0 var(--ink)}
*{box-sizing:border-box}
[hidden]{display:none !important}
html,body{margin:0}
body{background:var(--paper);color:var(--ink);font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;min-height:100dvh;display:flex;flex-direction:column}
header{position:sticky;top:0;z-index:20;display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;padding:12px 20px;background:var(--paper);border-bottom:2px solid var(--ink)}
.brand{display:flex;align-items:center;gap:9px;font-weight:900;font-size:18px;letter-spacing:-.03em}
.mark{width:14px;height:14px;background:var(--lime);border:2px solid var(--ink);transform:rotate(-8deg)}
.head-right{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.pill{font:700 11px/1 ui-monospace,SFMono-Regular,Menlo,monospace;text-transform:uppercase;letter-spacing:.08em;border:2px solid var(--ink);background:var(--white);padding:6px 9px;box-shadow:2px 2px 0 var(--ink);white-space:nowrap}
.pill.warn{background:var(--pink)}
.muted{font:600 12px ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--muted)}
a.ghost{color:var(--ink);font-weight:800;text-decoration:none;border-bottom:2px solid var(--ink);font-size:13px}
main{width:100%;max-width:1180px;margin:0 auto;padding:20px;flex:1}
.progress{height:10px;border:2px solid var(--ink);background:var(--white);margin-bottom:16px;box-shadow:3px 3px 0 var(--ink)}
#bar{height:100%;width:0;background:var(--lime);transition:width .25s ease}
.card{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(340px,.6fr);border:2px solid var(--ink);background:var(--white);box-shadow:var(--shadow)}
.shot{position:relative;background:#0a0a0a;display:grid;place-items:center;min-height:280px;border-right:2px solid var(--ink)}
.shot img{display:block;width:100%;height:auto;max-height:64vh;object-fit:contain;cursor:zoom-in}
.zoom-button{position:absolute;right:12px;bottom:12px}
.side{padding:20px;display:flex;flex-direction:column;gap:13px}
.meta{display:flex;flex-wrap:wrap;align-items:center;gap:8px;justify-content:space-between}
.source{font:700 11px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;text-transform:uppercase;letter-spacing:.07em;color:var(--muted);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.meta-pills{display:flex;gap:6px;flex-wrap:wrap}
label{font:800 11px/1 ui-monospace,SFMono-Regular,Menlo,monospace;text-transform:uppercase;letter-spacing:.1em}
textarea{width:100%;min-height:170px;resize:vertical;border:2px solid var(--ink);background:#fff;padding:12px;font:500 15px/1.55 ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--ink)}
textarea:focus{outline:3px solid var(--lime);outline-offset:2px}
.hint{margin:0;font-size:12px;line-height:1.5;color:var(--muted)}
.actions{display:flex;flex-wrap:wrap;gap:9px}
button{font:800 13px/1 ui-sans-serif,system-ui;border:2px solid var(--ink);padding:11px 15px;background:var(--white);color:var(--ink);cursor:pointer;box-shadow:3px 3px 0 var(--ink);transition:transform .06s,box-shadow .06s}
button.primary{background:var(--ink);color:var(--white)}
button.danger{background:var(--pink)}
button.ghost-button{box-shadow:none;border-color:transparent;text-decoration:underline;padding-left:4px;padding-right:4px}
button:active{transform:translate(2px,2px);box-shadow:1px 1px 0 var(--ink)}
button:disabled{opacity:.4;cursor:not-allowed;box-shadow:none;transform:none}
.open-app{align-self:flex-start;font-weight:800;color:var(--ink);text-decoration:none;border-bottom:2px solid var(--ink);font-size:13px}
.banner{border:2px solid var(--ink);background:var(--pink);padding:10px 14px;font-weight:800;margin-bottom:16px;box-shadow:3px 3px 0 var(--ink)}
.empty{border:2px dashed var(--ink);background:var(--white);padding:48px 24px;text-align:center}
.empty h1{margin:0 0 8px;font-size:clamp(2rem,6vw,3.2rem);letter-spacing:-.04em}
.empty p{margin:0 auto 20px;max-width:520px;color:var(--muted);line-height:1.6}
footer{border-top:2px solid var(--ink);padding:12px 20px;font:600 11px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--muted);text-align:center;background:var(--paper)}
#zoom-layer{position:fixed;inset:0;z-index:60;background:rgba(6,6,6,.95);display:grid;place-items:center;padding:20px;cursor:zoom-out}
#zoom-layer img{max-width:100%;max-height:100%;object-fit:contain;border:2px solid rgba(255,255,255,.25)}
#toast{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);z-index:70;background:var(--ink);color:var(--white);border:2px solid var(--white);padding:12px 18px;font-weight:800;box-shadow:4px 4px 0 rgba(255,255,255,.18);max-width:calc(100vw - 32px);text-align:center}
@media(max-width:900px){.card{grid-template-columns:1fr}.shot{border-right:0;border-bottom:2px solid var(--ink)}.shot img{max-height:42vh}main{padding:14px}header{padding:10px 14px}}
</style>
</head>
<body>
<header>
  <div class="brand"><span class="mark"></span>OCR review</div>
  <div class="head-right">
    <span id="remaining" class="pill">memuat…</span>
    <span id="session" class="muted">0 diproses</span>
    <a id="app-link" class="ghost" href="${input.appOrigin}" target="_blank" rel="noreferrer">wordkeep ↗</a>
  </div>
</header>
<main>
  <div id="readonly" class="banner" hidden>Mode read-only: tombol simpan dan buang dinonaktifkan.</div>
  <div class="progress" aria-hidden="true"><div id="bar"></div></div>
  <section id="card" class="card" hidden>
    <div class="shot">
      <img id="shot" alt="Screenshot capture" />
      <button type="button" id="zoom" class="zoom-button">Zoom</button>
    </div>
    <div class="side">
      <div class="meta">
        <span id="source" class="source">Tanpa sumber</span>
        <span class="meta-pills"><span id="confidence" class="pill">conf —</span><span id="weak" class="pill">weak 0</span></span>
      </div>
      <label for="text">Teks OCR → Context</label>
      <textarea id="text" spellcheck="false" autocomplete="off"></textarea>
      <p class="hint">Edit kalau ada typo, lalu simpan. Teks OCR asli tetap tersimpan; yang berubah hanya Context capture ini.</p>
      <div class="actions">
        <button type="button" id="save" class="primary">Pakai teks ini</button>
        <button type="button" id="dismiss" class="danger">Buang</button>
        <button type="button" id="skip" class="ghost-button">Lewati</button>
        <button type="button" id="undo" class="ghost-button" disabled>Undo</button>
      </div>
      <a id="open-app" class="open-app" href="#" target="_blank" rel="noreferrer">Buka halaman capture ↗</a>
    </div>
  </section>
  <section id="empty" class="empty" hidden>
    <h1 id="empty-title">Selesai</h1>
    <p id="empty-copy">Tidak ada suggestion yang tersisa.</p>
    <button type="button" id="reload">Muat ulang antrian</button>
  </section>
</main>
<footer>Enter simpan · Ctrl/Cmd+Enter simpan dari textarea · D buang · N lewati · U undo · Z zoom · Esc tutup zoom</footer>
<div id="zoom-layer" hidden><img id="zoom-image" alt="Screenshot diperbesar" /></div>
<div id="toast" role="status" aria-live="polite" hidden></div>
<script>
(function () {
  'use strict';
  var TOKEN = ${JSON.stringify(input.token)};
  var READ_ONLY = ${input.readOnly ? "true" : "false"};
  var QUEUE_LIMIT = ${input.queueLimit};
  var els = {
    remaining: document.getElementById('remaining'),
    session: document.getElementById('session'),
    bar: document.getElementById('bar'),
    readonly: document.getElementById('readonly'),
    card: document.getElementById('card'),
    empty: document.getElementById('empty'),
    emptyTitle: document.getElementById('empty-title'),
    emptyCopy: document.getElementById('empty-copy'),
    reload: document.getElementById('reload'),
    shot: document.getElementById('shot'),
    zoom: document.getElementById('zoom'),
    zoomLayer: document.getElementById('zoom-layer'),
    zoomImage: document.getElementById('zoom-image'),
    source: document.getElementById('source'),
    confidence: document.getElementById('confidence'),
    weak: document.getElementById('weak'),
    text: document.getElementById('text'),
    save: document.getElementById('save'),
    dismiss: document.getElementById('dismiss'),
    skip: document.getElementById('skip'),
    undo: document.getElementById('undo'),
    openApp: document.getElementById('open-app'),
    toast: document.getElementById('toast')
  };
  var state = { ids: [], items: [], current: null, processed: 0, busy: false, skipped: new Set(), canUndo: false, emptyKind: null, pollFailures: 0 };
  var toastTimer = null;
  var polling = false;

  function format(value) { return Number(value).toLocaleString('id-ID'); }

  function toast(message) {
    els.toast.hidden = false;
    els.toast.textContent = message;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { els.toast.hidden = true; }, 3200);
  }

  function request(path, options) {
    var init = Object.assign({ cache: 'no-store' }, options || {});
    var headers = Object.assign({ 'x-review-token': TOKEN }, (options && options.headers) || {});
    if (init.body) headers['content-type'] = 'application/json';
    init.headers = headers;
    return fetch(path, init).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (data) {
        if (!response.ok) {
          var error = new Error(data.message || 'Request gagal.');
          error.code = data.code;
          error.status = response.status;
          throw error;
        }
        return data;
      });
    });
  }

  function setRemaining(remaining) {
    els.remaining.textContent = format(remaining) + ' sisa';
    els.session.textContent = format(state.processed) + ' diproses';
    var total = remaining + state.processed;
    els.bar.style.width = total > 0 ? Math.round((state.processed / total) * 100) + '%' : '0%';
  }

  function syncButtons() {
    var hasItem = Boolean(state.current);
    els.save.disabled = state.busy || !hasItem || READ_ONLY;
    els.dismiss.disabled = state.busy || !hasItem || READ_ONLY;
    els.skip.disabled = state.busy || !hasItem;
    els.undo.disabled = state.busy || !state.canUndo || READ_ONLY;
  }

  function syncSaveLabel() {
    if (!state.current) return;
    var dirty = els.text.value.trim() !== state.current.text.trim();
    els.save.textContent = dirty ? 'Simpan hasil edit' : 'Pakai teks ini';
  }

  function removeCurrent() {
    if (!state.current) return;
    var id = state.current.id;
    state.ids = state.ids.filter(function (value) { return value !== id; });
    state.items = state.items.filter(function (item) { return item.id !== id; });
    state.current = null;
  }

  function show(item) {
    state.current = item;
    state.emptyKind = null;
    els.card.hidden = false;
    els.empty.hidden = true;
    els.shot.src = '/img/' + item.id + '?t=' + encodeURIComponent(TOKEN);
    els.shot.alt = 'Screenshot ' + item.id;
    els.zoomImage.src = els.shot.src;
    els.text.value = item.text;
    els.source.textContent = item.source || 'Tanpa sumber';
    els.confidence.textContent = item.confidence === null ? 'conf —' : 'conf ' + item.confidence + '%';
    els.confidence.className = item.confidence !== null && item.confidence < 70 ? 'pill warn' : 'pill';
    els.weak.textContent = 'weak ' + (item.weakWords === null ? '—' : item.weakWords);
    els.openApp.href = item.appUrl;
    els.openApp.textContent = 'Buka di app ↗';
    syncSaveLabel();
    syncButtons();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function showEmpty(kind) {
    state.emptyKind = kind;
    state.current = null;
    els.card.hidden = true;
    els.empty.hidden = false;
    if (kind === 'skipped') {
      els.emptyTitle.textContent = 'Semua dilewati';
      els.emptyCopy.textContent = 'Item yang tersisa sudah kamu lewati di sesi ini. Muat ulang untuk memunculkannya lagi.';
    } else if (kind === 'error') {
      els.emptyTitle.textContent = 'Gagal memuat';
      els.emptyCopy.textContent = 'Antrian tidak bisa dibaca. Cek koneksi ke database lalu muat ulang.';
    } else {
      els.emptyTitle.textContent = 'Selesai';
      els.emptyCopy.textContent = 'Tidak ada suggestion OCR yang tersisa. Context sudah terisi semua.';
    }
    syncButtons();
  }

  function refreshState() {
    return request('/api/state').then(function (data) {
      state.ids = data.ids;
      if (data.readOnly) els.readonly.hidden = false;
      setRemaining(data.remaining);
      return data;
    });
  }

  function fetchItems() {
    return request('/api/items?limit=' + encodeURIComponent(String(QUEUE_LIMIT))).then(function (data) {
      state.items = data.items.filter(function (item) { return !state.skipped.has(item.id); });
      return state.items;
    });
  }

  function next() {
    var item = state.items.shift();
    while (item && (!state.ids.includes(item.id) || state.skipped.has(item.id))) {
      item = state.items.shift();
    }
    if (item) {
      show(item);
      return Promise.resolve();
    }
    return Promise.resolve()
      .then(function () { return refreshState(); })
      .then(function (data) { return data.ids.length > 0 ? fetchItems() : []; })
      .then(function () {
        var nextItem = state.items.shift();
        while (nextItem && (!state.ids.includes(nextItem.id) || state.skipped.has(nextItem.id))) {
          nextItem = state.items.shift();
        }
        if (nextItem) show(nextItem);
        else showEmpty(state.skipped.size > 0 && state.ids.length > 0 ? 'skipped' : 'idle');
      });
  }

  function refreshAndNext() {
    return refreshState().then(fetchItems).then(next);
  }

  function save() {
    if (!state.current || state.busy || READ_ONLY) return;
    var text = els.text.value.trim();
    if (!text) { toast('Teks kosong. Pakai Buang kalau memang tidak ada teks.'); return; }
    var id = state.current.id;
    state.busy = true;
    syncButtons();
    request('/api/save', { method: 'POST', body: JSON.stringify({ id: id, text: text }) })
      .then(function (data) {
        state.processed += 1;
        state.canUndo = true;
        removeCurrent();
        setRemaining(data.remaining);
        toast('Context tersimpan');
        return next();
      })
      .catch(function (error) {
        if (error.code === 'ALREADY_PROCESSED') {
          toast('Item ini sudah diproses di tempat lain');
          removeCurrent();
          return refreshAndNext();
        }
        toast(error.message);
      })
      .finally(function () { state.busy = false; syncButtons(); });
  }

  function dismiss() {
    if (!state.current || state.busy || READ_ONLY) return;
    var id = state.current.id;
    state.busy = true;
    syncButtons();
    request('/api/dismiss', { method: 'POST', body: JSON.stringify({ id: id }) })
      .then(function (data) {
        state.processed += 1;
        state.canUndo = true;
        removeCurrent();
        setRemaining(data.remaining);
        toast('Dibuang · U untuk undo');
        return next();
      })
      .catch(function (error) {
        if (error.code === 'ALREADY_PROCESSED') {
          toast('Item ini sudah diproses di tempat lain');
          removeCurrent();
          return refreshAndNext();
        }
        toast(error.message);
      })
      .finally(function () { state.busy = false; syncButtons(); });
  }

  function skip() {
    if (!state.current || state.busy) return;
    state.skipped.add(state.current.id);
    removeCurrent();
    toast('Dilewati');
    next();
  }

  function undo() {
    if (state.busy || !state.canUndo || READ_ONLY) return;
    state.busy = true;
    syncButtons();
    request('/api/undo', { method: 'POST' })
      .then(function (data) {
        state.processed = Math.max(0, state.processed - 1);
        state.canUndo = false;
        state.items = state.items.filter(function (item) { return item.id !== data.item.id; });
        state.ids = state.ids.concat([data.item.id]);
        setRemaining(data.remaining);
        show(data.item);
        toast('Aksi terakhir dikembalikan');
      })
      .catch(function (error) { toast(error.message); })
      .finally(function () { state.busy = false; syncButtons(); });
  }

  function poll() {
    if (polling || state.busy || document.hidden) return;
    polling = true;
    request('/api/state')
      .then(function (data) {
        if (state.pollFailures >= 3) toast('Tersambung lagi ke server');
        state.pollFailures = 0;
        state.ids = data.ids;
        setRemaining(data.remaining);
        if (state.current && !data.ids.includes(state.current.id)) {
          toast('Item ini sudah diproses di tempat lain');
          removeCurrent();
          return refreshAndNext();
        }
        if (!state.current && data.ids.length > 0 && state.emptyKind !== 'skipped') {
          return refreshAndNext();
        }
        if (state.current && state.items.length < 3 && data.ids.length > 0) {
          return fetchItems();
        }
      })
      .catch(function () {
        state.pollFailures += 1;
        if (state.pollFailures === 3) toast('Koneksi ke server terputus — cek tunnel SSH.');
      })
      .finally(function () { polling = false; });
  }

  els.text.addEventListener('input', syncSaveLabel);
  els.save.addEventListener('click', save);
  els.dismiss.addEventListener('click', dismiss);
  els.skip.addEventListener('click', skip);
  els.undo.addEventListener('click', undo);
  els.reload.addEventListener('click', function () {
    state.skipped.clear();
    state.emptyKind = null;
    refreshAndNext().catch(function (error) { toast(error.message); });
  });
  els.shot.addEventListener('click', function () { els.zoomLayer.hidden = false; });
  els.zoom.addEventListener('click', function () { els.zoomLayer.hidden = false; });
  els.zoomLayer.addEventListener('click', function () { els.zoomLayer.hidden = true; });
  document.addEventListener('keydown', function (event) {
    var tag = event.target && event.target.tagName;
    var typing = tag === 'TEXTAREA' || tag === 'INPUT';
    var activating = tag === 'BUTTON' || tag === 'A';
    if (event.key === 'Escape') {
      els.zoomLayer.hidden = true;
      if (typing) event.target.blur();
      return;
    }
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      save();
      return;
    }
    if (typing) return;
    if (event.key === 'Enter') {
      if (activating) return;
      event.preventDefault();
      save();
    }
    else if (event.key === 'd' || event.key === 'D') { event.preventDefault(); dismiss(); }
    else if (event.key === 'n' || event.key === 'N') { event.preventDefault(); skip(); }
    else if (event.key === 'u' || event.key === 'U') { event.preventDefault(); undo(); }
    else if (event.key === 'z' || event.key === 'Z') { event.preventDefault(); els.zoomLayer.hidden = false; }
  });
  window.addEventListener('beforeunload', function (event) {
    if (state.current && els.text.value.trim() !== state.current.text.trim()) {
      event.preventDefault();
      event.returnValue = '';
    }
  });

  if (READ_ONLY) els.readonly.hidden = false;
  refreshState()
    .then(fetchItems)
    .then(next)
    .catch(function (error) { toast(error.message); showEmpty('error'); });
  setInterval(poll, 2500);
})();
</script>
</body>
</html>`;
}

async function main(): Promise<void> {
  const options = parseOptions(Bun.argv.slice(2), process.env);
  if (options.help) {
    console.log(`Usage: bun run ocr:review [--host 127.0.0.1] [--port ${DEFAULT_PORT}] [--queue ${DEFAULT_QUEUE_LIMIT}] [--read-only] [--token TOKEN]

Serves a local review page for image captures whose OCR result is still a
suggestion. The page shows the screenshot and the OCR text, lets you accept or
edit it into Context, and polls the queue every 2.5 seconds so work done on
another device disappears from the list. It binds to loopback only; open it
through an SSH tunnel.

Options:
  --host       Loopback host to bind (default 127.0.0.1).
  --port       Port to bind (default ${DEFAULT_PORT}).
  --queue      Items returned per queue page, 1-${MAX_QUEUE_LIMIT} (default ${DEFAULT_QUEUE_LIMIT}).
  --read-only  Serve the page but reject Save and Dismiss.
  --token      Shared token for URLs and API calls (or OCR_REVIEW_TOKEN).
  --help       Print this message.

The token is printed at startup. Keep the page behind SSH:
  ssh -N -L ${DEFAULT_PORT}:127.0.0.1:${DEFAULT_PORT} jakarta`);
    return;
  }

  const config = getConfig();
  const database = createDatabase(config);
  const repository = new DrizzleCaptureRepository(database.db);
  const storage = new S3ObjectStorage(config);
  const captureService = new CaptureService(
    repository,
    storage,
    new SharpImageProcessor(),
    config.S3_PRESIGNED_URL_TTL_SECONDS,
  );
  const appOrigin = config.APP_ORIGIN.replace(/\/+$/, "");

  let lastAction: { snapshot: ReviewSnapshot; expiresAt: number } | null = null;

  const queueWhere = () => and(
    eq(captures.kind, "image"),
    eq(captures.ocrStatus, "suggested"),
    isNotNull(captures.ocrText),
    sql`btrim(${captures.ocrText}) <> ''`,
    sql`(${captures.contextText} is null or btrim(${captures.contextText}) = '')`,
  );

  async function loadState() {
    const rows = await database.db
      .select({ id: captures.id })
      .from(captures)
      .where(queueWhere())
      .orderBy(asc(captures.uploadedAt), asc(captures.id));
    return {
      remaining: rows.length,
      ids: rows.map((row) => row.id),
      readOnly: options.readOnly,
    };
  }

  async function loadItems(limit: number): Promise<ReviewItem[]> {
    const rows = await database.db
      .select({
        id: captures.id,
        ocrText: captures.ocrText,
        ocrConfidence: captures.ocrConfidence,
        ocrWeakWords: captures.ocrWeakWords,
        sourceType: captures.sourceType,
        sourceTitle: captures.sourceTitle,
        sourceDetail: captures.sourceDetail,
        uploadedAt: captures.uploadedAt,
      })
      .from(captures)
      .where(queueWhere())
      .orderBy(asc(captures.uploadedAt), asc(captures.id))
      .limit(limit);
    return rows.flatMap((row) => {
      if (!row.ocrText) return [];
      const source = [row.sourceTitle, row.sourceDetail]
        .filter((part): part is string => Boolean(part?.trim()))
        .join(" · ") || row.sourceType?.trim() || null;
      return [{
        id: row.id,
        text: row.ocrText,
        confidence: row.ocrConfidence,
        weakWords: row.ocrWeakWords,
        source,
        uploadedAt: row.uploadedAt.toISOString(),
        appUrl: `${appOrigin}/captures/${row.id}`,
      }];
    });
  }

  async function loadItem(id: string): Promise<ReviewItem | null> {
    const rows = await database.db
      .select({
        id: captures.id,
        ocrText: captures.ocrText,
        ocrConfidence: captures.ocrConfidence,
        ocrWeakWords: captures.ocrWeakWords,
        sourceType: captures.sourceType,
        sourceTitle: captures.sourceTitle,
        sourceDetail: captures.sourceDetail,
        uploadedAt: captures.uploadedAt,
      })
      .from(captures)
      .where(eq(captures.id, id))
      .limit(1);
    const row = rows[0];
    if (!row?.ocrText) return null;
    const source = [row.sourceTitle, row.sourceDetail]
      .filter((part): part is string => Boolean(part?.trim()))
      .join(" · ") || row.sourceType?.trim() || null;
    return {
      id: row.id,
      text: row.ocrText,
      confidence: row.ocrConfidence,
      weakWords: row.ocrWeakWords,
      source,
      uploadedAt: row.uploadedAt.toISOString(),
      appUrl: `${appOrigin}/captures/${row.id}`,
    };
  }

  function log(action: string, id: string | null, remaining: number): void {
    console.log(JSON.stringify({
      at: new Date().toISOString(),
      action,
      id,
      remaining,
    }));
  }

  function authorized(request: Request, url: URL): boolean {
    const header = request.headers.get("x-review-token");
    if (header && safeEqual(header, options.token)) return true;
    const query = url.searchParams.get("t");
    return Boolean(query && safeEqual(query, options.token));
  }

  async function handlePost(request: Request, path: string): Promise<Response> {
    if (options.readOnly) {
      throw new HttpError(403, "READ_ONLY", "Halaman berjalan dalam mode read-only.");
    }
    if (path === "/api/undo") {
      if (!lastAction) throw new HttpError(409, "NOTHING_TO_UNDO", "Tidak ada aksi yang bisa dibatalkan.");
      if (Date.now() > lastAction.expiresAt) {
        lastAction = null;
        throw new HttpError(409, "UNDO_EXPIRED", "Batas waktu undo sudah lewat.");
      }
      const snapshot = lastAction.snapshot;
      const restored = await database.db
        .update(captures)
        .set({ ...undoPatch(snapshot), updatedAt: new Date() })
        .where(eq(captures.id, snapshot.id))
        .returning({ id: captures.id });
      if (restored.length === 0) throw new HttpError(404, "CAPTURE_NOT_FOUND", "Capture tidak ditemukan.");
      lastAction = null;
      const data = await loadState();
      log("undo", snapshot.id, data.remaining);
      const item = await loadItem(snapshot.id);
      if (!item) throw new HttpError(409, "ITEM_UNAVAILABLE", "Capture tidak lagi punya teks OCR.");
      return json({ ok: true, remaining: data.remaining, item });
    }

    const body = await readJson(request);
    const id = requireUuid(body.id);
    const capture = await repository.findById(id);
    if (!capture) throw new HttpError(404, "CAPTURE_NOT_FOUND", "Capture tidak ditemukan.");
    if (!canReviewCapture(capture)) {
      throw new HttpError(409, "ALREADY_PROCESSED", "Capture ini sudah bukan suggestion yang kosong.");
    }

    if (path === "/api/save") {
      const text = normalizeReviewText(body.text);
      if (!text) {
        throw new HttpError(400, "INVALID_TEXT", `Teks harus 1-${MAX_TEXT_LENGTH} karakter.`);
      }
      lastAction = { snapshot: snapshotForUndo(capture), expiresAt: Date.now() + UNDO_WINDOW_MS };
      await captureService.update(id, { contextText: text });
      const data = await loadState();
      log("save", id, data.remaining);
      return json({ ok: true, remaining: data.remaining });
    }

    if (path === "/api/dismiss") {
      lastAction = { snapshot: snapshotForUndo(capture), expiresAt: Date.now() + UNDO_WINDOW_MS };
      await repository.update(id, dismissPatch(capture));
      const data = await loadState();
      log("dismiss", id, data.remaining);
      return json({ ok: true, remaining: data.remaining });
    }

    throw new HttpError(404, "NOT_FOUND", "Endpoint tidak ditemukan.");
  }

  async function handleRequest(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/favicon.ico") return new Response(null, { status: 204 });
    if (!authorized(request, url)) {
      return json({ code: "UNAUTHORIZED", message: "Token tidak valid. Buka URL lengkap dengan ?t=TOKEN." }, 401);
    }

    try {
      if (request.method === "GET" && path === "/") {
        return new Response(renderPage({ token: options.token, appOrigin, readOnly: options.readOnly, queueLimit: options.queueLimit }), {
          headers: {
            "content-type": "text/html; charset=utf-8",
            ...securityHeaders(),
          },
        });
      }

      if (request.method === "GET" && path === "/api/state") {
        return json(await loadState());
      }

      if (request.method === "GET" && path === "/api/items") {
        const rawLimit = url.searchParams.get("limit");
        const limit = rawLimit === null ? options.queueLimit : Number(rawLimit);
        if (!Number.isInteger(limit) || limit < 1 || limit > MAX_QUEUE_LIMIT) {
          throw new HttpError(400, "INVALID_LIMIT", `limit harus 1-${MAX_QUEUE_LIMIT}.`);
        }
        return json({ items: await loadItems(limit) });
      }

      const imageMatch = path.match(/^\/img\/([0-9a-f-]{36})$/i);
      if (request.method === "GET" && imageMatch) {
        const id = requireUuid(imageMatch[1]);
        const capture = await repository.findById(id);
        if (!capture || capture.kind !== "image" || !capture.objectKey) {
          throw new HttpError(404, "IMAGE_NOT_FOUND", "Gambar tidak ditemukan.");
        }
        const stored = await storage.get(capture.objectKey);
        return new Response(Uint8Array.from(stored.bytes).buffer, {
          headers: {
            "content-type": stored.contentType ?? capture.mimeType ?? "image/webp",
            "content-length": String(stored.bytes.byteLength),
            "cache-control": "private, max-age=300",
            "x-content-type-options": "nosniff",
          },
        });
      }

      if (request.method === "POST" && (path === "/api/save" || path === "/api/dismiss" || path === "/api/undo")) {
        return await handlePost(request, path);
      }

      return json({ code: "NOT_FOUND", message: "Endpoint tidak ditemukan." }, 404);
    } catch (error) {
      if (error instanceof HttpError) {
        return json({ code: error.code, message: error.message }, error.status);
      }
      console.error(error);
      return json({ code: "INTERNAL", message: "Terjadi kesalahan di server." }, 500);
    }
  }

  const state = await loadState();
  const server = Bun.serve({
    hostname: options.host,
    port: options.port,
    fetch: handleRequest,
  });

  const link = `http://${displayHost(options.host)}:${options.port}/?t=${options.token}`;
  console.log(`OCR review ready: ${link}`);
  console.log(`Queue: ${state.remaining} suggestion(s), oldest first. Mode: ${options.readOnly ? "read-only" : "write"}.`);
  console.log(`Tunnel: ssh -N -L ${options.port}:127.0.0.1:${options.port} jakarta`);

  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    await server.stop(true);
    await database.client.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

if (import.meta.main) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
