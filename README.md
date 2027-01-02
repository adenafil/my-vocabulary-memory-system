<p align="center">
  <img src="apps/web/public/icons/wordkeep-mark.svg" alt="Wordkeep logo" width="96" />
</p>

# Wordkeep — personal vocabulary memory system

Wordkeep (*your personal language archive*) is a private, single-user
vocabulary memory system. The current implementation provides a Bun workspace,
a Hono API, PostgreSQL migrations, server-side session authentication, private
S3-compatible object storage, Capture Sessions, capture upload and curation,
manual and bounded background subtitle text extraction, SRT subtitle import,
automatic video frame import, terms and encounters,
deliberate reviews, personal statistics, duplicate detection, data export, and
an installable Vite/React PWA with a Web Share Target.

## Requirements

You need the following software and services before you run the API:

- Bun 1.5.0 or later.
- PostgreSQL 13 or newer with a dedicated application database and non-superuser role.
- A private S3-compatible bucket with bucket-scoped credentials.
- Tesseract OCR with English language data (`tesseract-ocr` and
  `tesseract-ocr-eng` on Debian/Ubuntu) for the manual subtitle reader and the
  scheduled Context backfill. Add `tesseract-ocr-ind` for Indonesian subtitle
  captures. English reads run on the best-quality LSTM data vendored at
  `apps/api/assets/tessdata/`; the distro package still provides the `tesseract`
  binary, the optional Indonesian data, and the fallback when the vendored
  directory is absent.
- FFmpeg and ffprobe (`ffmpeg` on Debian/Ubuntu) for video frame import.
  The bundled Roboto font is used for burned-in subtitles; no extra font
  package is required.

Do not use PostgreSQL's `postgres` superuser as `DATABASE_URL`. Do not enable public bucket access.

## Install and configure

Set up a local development environment with these steps:

1. Install dependencies:

   ```sh
   bun install
   ```

2. Copy the environment template to the repository root and replace every
   placeholder:

   ```sh
   cp .env.example .env
   ```

   Workspace scripts load this root `.env` explicitly, even though Bun runs the
   API package from `apps/api`.

   Review cards are optional. To enable Web Push, generate a VAPID key pair and
   put all three values in the root `.env`:

   ```sh
   bunx web-push generate-vapid-keys
   ```

   Set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and a contact
   `VAPID_SUBJECT` (for example `mailto:owner@example.com`). Without the key
   pair the API still runs; the review-card panel stays hidden. Changing the
   key pair invalidates every existing device subscription, so each device must
   opt in again.

3. Create a dedicated PostgreSQL database and login role through your approved
   administrative connection. Grant the role only the privileges needed to
   connect to its database and create or modify objects in the application
   schema.

4. Generate or review the checked-in migration, then apply it:

   ```sh
   bun run db:check
   bun run db:migrate
   ```

5. Create the only application user. The email address is the sign-in
   identity; the optional username is the display name and API-key identity.
   The command prompts for the password twice without displaying it:

   ```sh
   bun run user:create --email=owner@example.com [--username=owner]
   ```

   The username defaults to the part of the email before `@`. The password
   must contain 12 to 1,024 characters. The command refuses to create a second
   user and never prints the password or password hash. Don't pass the password
   as a command-line argument because shell history, process listings, and
   deployment logs can expose it.

6. Start the API and web application:

   ```sh
   bun run dev
   ```

The React application runs at `http://localhost:4321`, and its Vite development server
proxies API requests to `http://localhost:3000`. The liveness endpoint is
`GET /health/live`. The readiness endpoint is
`GET /health/ready`; it verifies PostgreSQL without uploading an object.

## Reset the owner password

If you forget the owner password, run the administrative reset command on the
machine that has access to the production environment and database:

```sh
bun run user:reset-password --email=owner@example.com
```

The command prompts for the new password twice without displaying it. A
successful reset updates the Argon2id password hash and revokes every active
session for that user in one database transaction. Log in again with the new
password on each device.

To change the owner's sign-in address, run:

```sh
bun run user:set-email --email=owner@example.com
```

This updates the single existing user without touching the password or any
sessions. It refuses to run when no user exists or when more than one user is
present.

The deprecated `user:bootstrap` command remains available for existing setup
automation, but new installations must use `user:create`.

## Verify the foundation

Run local checks that don't require network services with these commands:

```sh
bun run typecheck
bun run test
```

Database integration tests are opt-in and refuse to run against a database
whose name doesn't contain `test`. Create a disposable test database, then run:

```sh
TEST_DATABASE_URL='postgresql://app_test:secret@localhost:5432/vocabulary_test' \
  bun run test:integration
```

The private S3 diagnostic uploads, checks, signs, and deletes a small object. It
doesn't print the presigned URL. Run it only when PostgreSQL and S3 credentials
in `.env` point to the intended resources:

```sh
bun run connections:check
```

## API endpoints

The full HTTP contract lives in [`apps/api/openapi.yml`](apps/api/openapi.yml),
an OpenAPI 3.1 document covering every route the API registers. A parity test,
`apps/api/tests/http/openapi.test.ts`, fails when the Hono router and the spec
drift apart.

- **Base URL:** `http://localhost:3000` by default; the API listens on `PORT`
  and the web dev server proxies `/api` and `/health` to it.
- **Browser auth:** `POST /api/v1/auth/login` takes an email and password and
  sets the HttpOnly `vocabulary_session` cookie. Health probes and login are
  public; every other endpoint requires the cookie.
- **API-key auth:** the remote video-import endpoints also accept `X-API-Key`
  with the `video_import` scope. Create keys with `POST /api/v1/api-keys`; the
  token is returned once and only its hash is stored.
- **Errors:** every failure uses
  `{ "error": { "code", "message", "requestId", "details?" } }`.

Build the rendered reference locally with:

```sh
bun run openapi:docs
```

Then open `apps/api/dist/openapi.html`. This is a one-shot build, so rerun the
command after editing the spec.

Validate the document with `bun run openapi:check`.

`POST /api/v1/reviews/next` accepts `recognition`, `excludedTermIds`, `queue`,
and an optional `captureSessionId` in its JSON body. A term appears at most once
during the current review round. A saved review also starts that term's review
spacing, which defaults to seven days and is configurable from 1 to 365 days in
Settings; Skip only excludes it for the current round. `queue` picks the card
pool: `waiting` serves terms outside their spacing, including terms never
reviewed; `never` serves only terms with no saved review; and `all` includes
terms still resting. When `captureSessionId` is present, candidates come from
Terms encountered in that Session, the latest Encounter inside that Session
supplies the recognition, and the displayed Encounter comes from that Session.
Changing the spacing applies to every term immediately, counted from its latest
review. If no matching terms are waiting, the response explains that state; the
Review setup dialog can widen the queue without repeating terms already seen in
the round.

There is no signup, OAuth, JWT, public password-reset, automatic translation,
automatic tagging or term extraction, or AI processing endpoint. Password
recovery is available only through the administrative `user:reset-password` CLI
command. OCR is local Tesseract: the manual reader is an HTTP endpoint, and the
Context backfill is a scheduled CLI batch described below.

The capture upload endpoint accepts JPEG, PNG, or WebP input up to 20 MiB. It
validates the file signature, limits decoded pixels, removes metadata, creates
bounded WebP display objects, stores them privately in S3-compatible storage, and
creates an `inbox` row. If object upload or the database insert fails, it
removes objects already uploaded during that request.

One upload action accepts at most 200 files. The browser uploads up to three
files concurrently through independent requests, and the upload manifest
preserves the selected order. Run `bun run media:cleanup` from a scheduled VPS
job to retry any object-storage deletion that failed after its database transaction.

Capture content can be replaced or cleared in place without deleting the
capture. `PUT /api/v1/captures/:captureId/image` accepts the same multipart
image (and optional PDF metadata) as upload and returns
`{ "capture": <upload summary>, "duplicate" }`. Replacing with an image already
saved on another capture returns `409` `DUPLICATE_CAPTURE` with the existing
capture id in `details`; uploading the capture's own image returns the duplicate
summary without changing it. `DELETE /api/v1/captures/:captureId/content`
clears an image or text capture and returns the full capture. Both remove Thread
paragraphs and keep metadata, Session, dates, and linked encounters; clearing
resets OCR state, PDF content fields, and queues the old stored object for
deletion. An `inbox` capture moves to `in_progress`, raw YouTube moments return
`400` `CAPTURE_CONTENT_UNSUPPORTED`, and merged captures return `409`
`CAPTURE_CONTENT_MERGED` until they are split. Capture responses expose
`hasContent`, and a cleared text capture returns `textContent: null`; `PATCH`
still requires non-empty text to replace a passage and never clears one.

The Add text dialog saves a pasted passage as a text Capture without a
screenshot. **Split into cards** turns one pasted page into several text
Captures, split by sentence (the default) or by paragraph, where blank lines
separate paragraphs and hard-wrapped lines inside a paragraph are collapsed.
The preview lets the owner edit each card, merge a card into the previous one,
or exclude it before saving. Kept cards are posted to
`POST /api/v1/captures/text/batch` in reading order and share one upload batch,
source metadata, and optional Session, so they stay grouped in the Inbox and
Session views. A split accepts up to 50,000 characters in total, 200 cards, and
10,000 characters per card. The client generates the batch id, card ids, and
positions, so retrying the same save returns the existing cards instead of
duplicating them; the endpoint responds `201` when it creates cards and `200`
when every card already exists.

A **Thread** breaks one PDF page capture or long text capture into ordered
paragraphs inside the same capture. `GET /api/v1/captures/:captureId` includes
`threadItems`; `PUT /api/v1/captures/:captureId/thread` replaces the ordered
paragraphs (keeping supplied ids for existing rows and deleting removed ones),
and `DELETE /api/v1/captures/:captureId/thread/:itemId` deletes one paragraph.
Each paragraph accepts up to 10,000 characters and a capture holds at most 200
paragraphs. A paragraph also accepts an optional `translation` (manual
Markdown, up to 10,000 characters): omitting it when updating keeps the saved
translation, `null` or an empty string clears it, and a string replaces it.
Paragraph translations are returned on `threadItems` and are searchable. `POST /api/v1/captures/:captureId/encounters` accepts an optional
`threadItemId` validated against that capture so the encounter is anchored to one
paragraph; deleting a paragraph clears that anchor (`onDelete: "set null"`) and
keeps the encounter as a page-level term using the capture's saved context.
Anchored paragraph text is resolved ahead of frame and capture context across
capture detail, term timelines, Review, Quick Review, notifications, Session
terms, search, and usage prompts. The paragraph-scoped AI prompt uses only that
paragraph's text.

Sessions are created, edited, searched, and deleted through
`/api/v1/capture-sessions`. `POST /api/v1/capture-sessions/bulk-delete` removes
1 to 200 Sessions atomically with
`{ "sessionIds": [...], "captureDisposition": "detach" | "delete" }` and
returns `{ "deletedCount" }`; duplicate ids are ignored, and a missing Session
returns `404` `CAPTURE_SESSION_NOT_FOUND` without changing anything. `detach`
keeps each Capture with its effective source metadata materialized and unlinks
upload batches; `delete` queues media deletion for capture and frame objects,
removes the captures and Sessions, and keeps canonical terms. The
single-session `DELETE` endpoint applies the same disposition semantics.

Session terms are listed by `GET /api/v1/capture-sessions/:sessionId/terms`
with `sort=recent|alpha`, `limit`, `cursor`, and optional `query`; each entry
carries the encounter's resolved paragraph anchor and frame (`frameId`), and
each page carries presigned `framesByCapture` for its merged image captures
alongside the capture's Context and Translation. The reader's place in that
list is stored per Session and sort:
`GET /api/v1/capture-sessions/:sessionId/terms/position?sort=...` returns
`{ "position": { "encounterId", "updatedAt" } | null }`, and
`PUT /api/v1/capture-sessions/:sessionId/terms/position` with
`{ "sort", "encounterId" }` upserts it. Saving validates that the encounter
belongs to a capture in the Session; deleting the Session or encounter
cascades to the saved position. The last sort chosen for each Session is
stored separately: `GET /api/v1/capture-sessions/:sessionId/terms/sort`
returns `{ "sort": "recent" | "alpha" }` (default `recent`), and
`PUT /api/v1/capture-sessions/:sessionId/terms/sort` with `{ "sort" }` upserts
it; deleting the Session cascades to it too.

`POST /api/v1/captures/:captureId/encounters/import` imports several terms and
an optional section 1 translation from a pasted AI result in one transaction and
responds with created and reused term counts, created and skipped encounter
counts, `translationSaved`, and per-item results. The body is
`{ "captureMediaId"?, "threadItemId"?, "translation"?, "items": [...] }` with up
to 50 items; each item carries `canonicalForm` and optional `termId`,
`partOfSpeech`, `surfaceForm`, `meaningInContext`, `recognition`, and `note`.
`translation` is Markdown up to 10,000 characters (including its section 1
heading) and is saved to the Thread paragraph when `threadItemId` is set,
otherwise to the capture; provide at least one item or a translation, and an
empty `items` array saves the translation alone. Items without `termId` reuse an
existing term matching normalized canonical form and part of speech or create a
new one; an item with `termId` reuses that term. An encounter already linked to
the same term at the same frame and Thread paragraph anchor is skipped,
including duplicates within the batch. The capture, frame, paragraph, and chosen
term ids are validated before the import runs.

`POST /api/v1/captures/:captureId/ocr` reads text from an image capture's crop.
The JSON body is `{ "region": { "x", "y", "width", "height" } }` with
normalized coordinates, plus an optional `lang` of `eng`, `ind`, or `eng+ind`.
It responds with `{ "text", "psm", "confidence", "weakWords" }` and, when
cleanup dropped letter noise, `noiseWords`: `confidence` is the mean word
confidence of the returned reading, and `weakWords` counts the returned
reading's words that scored under 70 individually — one mangled word next to
confident neighbours barely moves the mean, so the interface warns against the
count too. Tokens scoring under 70 that cannot be words (no letters, or one or
two letters outside a short list of common words) are removed as specular or
letterbox noise, leading subtitle dialogue markers (`- `, `– `, `— `) are
stripped, a capital I misread as a bare pipe or bracket (`| was`, `[t's`,
`[ don't`) is repaired while bracketed sound cues are left alone, and a stray
trailing pipe is dropped; `noiseWords` reports how many letter-bearing fragments cleanup removed so a reading with a
possible hole is never trusted silently. English
runs read the best-quality LSTM data vendored at
`apps/api/assets/tessdata/` (the repo ships `eng.traineddata` plus the `tsv`
config it needs) instead of the distro's fast model, which misread real
subtitle frames; Indonesian and `eng+ind` runs keep using the distro data.
Every request binarizes the
crop twice — a strict pass that only admits near-white glyph pixels, and a
loose pass at a lower threshold that can still read compression-eroded strokes —
then keeps the reading with the fuller text or, when both cover the same
ground, the higher mean word confidence after a two-point penalty per weak
word so a junk token cannot win by a fraction of a point. This endpoint is a
manual assist: it never runs during upload, and the web UI shows an editable
preview before filling Context, flagging a low mean confidence or weak words. Background
filling of empty Context is a separate scheduled batch described below; it never
runs inside an API request.
Image captures also offer **Copy AI prompt + OCR**, which puts the same editable
extraction into the copied AI prompt and
fills or appends it to Context and saves it there; that prompt is explicitly
text-only and never asks for the screenshot. The regular **Copy AI prompt**
action first opens a vocabulary picker: its Words or phrases field is an inline
combobox that opens source suggestions on focus or tap. With an empty query it
lists the top words from the saved source; typing searches the complete source
and returns matching words plus contiguous source phrases, with prefix matches
first and then frequency and source order. Arrow Up/Down move through the
bounded list, Enter adds the active suggestion or the typed draft when none is
active, and Escape closes the suggestions before the sheet. Clicking a
suggestion adds a chip without leaving the field, selected items stay out of
the list and are highlighted in the Source text wherever they occur as a whole
word or contiguous phrase (case-insensitive, including restored chips; removing
a chip clears its highlight), and the 20-item cap plus comma entry, paste,
Backspace, and free text with a no-match hint all work as before. The prompt is limited to the selected
list; skip the picker to let the AI choose. Selections are kept in page state
per capture and per Thread paragraph for the current page session, so closing
with the close button, Escape, or a successful copy and reopening the same
picker restores the chips, skipping does not clear them, and returning through
the queue restores them too; they do not survive a reload. For image captures,
the picker then asks whether the copied prompt should assume an
attached screenshot or work from saved Context text only. Choosing **With
attached screenshot** in a browser that can write images to the clipboard first
copies a resized PNG (long edge capped at 1280 px) and keeps the dialog open on
a **Copy prompt** step, so the screenshot is pasted first and the prompt second;
**Copy screenshot again** retries that first paste. The resize keeps vision
tokens low — Claude's standard tier bills a 1920×1080 frame at 1,560 tokens
versus 1,196 at 1280×720, and Gemini 2.x drops from six tiles to two — while the
original image stays available from the capture if subtitle text looks too
small. Browsers without image clipboard support fall back to copying the prompt
immediately and asking the user to attach the image, exactly as before. The
capture itself is never uploaded automatically. The text-only prompt never
mentions a screenshot and falls back to the stored OCR suggestion when Context
is empty. The **Share text** action on text captures uses the same
four-section, Markdown-formatted prompt without the picker, so screenshots, OCR
text, and saved passages produce comparable notes. Section 2
cites the dictionary and sense for each item, adds a short Indonesian
`Padanan`, includes at most two usage examples with their source (three only
when candidate senses need one example each), lists paired English and
Indonesian `Sinonim` for as many synonyms as fit the selected sense, and lists
paired English and Indonesian `Antonim` for the same sense, writing
`Tidak ada antonim yang jelas.` when no genuine opposite exists. The prompt
also splits the answer into separate `markdown` code blocks — one for each of
the four section headings and one per vocabulary item — so ChatGPT and Gemini
give each block its own copy button; WordKeep strips those transport fences
automatically when a block or the whole answer is pasted back, and **Paste AI
result** on a capture or Thread paragraph previews section 1 as the capture- or
paragraph-level translation and section 2 as encounter items before saving both
together. The API requires
the `tesseract` CLI with the matching language data, runs at most one OCR
process at a time with `OMP_THREAD_LIMIT=1` (a request may chain up to four
sequential Tesseract runs), and enforces a 15-second deadline; a busy server
returns 503. The vendored best model trades some runtime over the fast one
before the same deadline, and the pipeline sheds its optional follow-up passes
first.

To exercise the complete image pipeline against the isolated test database and
private S3-compatible storage, run the opt-in integration test:

```sh
RUN_S3_INTEGRATION=1 bun run test:integration
```

The test uses `apps/api/tests/fixtures/contoh.jpeg` and deletes its database row
and object-storage objects in a `finally` block.

### Background OCR backfill

`bun run ocr:backfill` is a resumable CLI batch that fills empty Context on
image captures from the display image (`captures.object_key`). It never touches
text captures, and never selects a capture that already has Context. Run it on
the API host so the private S3 endpoint is reachable.

The batch uses the narrowest band that yields readable text: the same bottom
subtitle band the manual reader offers by default, then a taller subtitle band,
a wider bottom band, and the full image last. A wider band is only a fallback
for a band with no usable words; it never replaces a readable narrow reading
just because the wider pass scores better, because the taller bands also admit
bright scene elements above the subtitle. The wider bands reach subtitles some
players place higher, at the cost of more noise. The scheduled job uses English
Tesseract data. A reading is written into Context only when all of these hold:
mean word confidence is at least 60, no word scored under 70, cleanup removed
no letter-bearing fragment (`noiseWords` is 0), the normalized text has 1–4
lines and at most 300 characters, it contains a letter, and it is not only a
sound cue such as `[MUSIC PLAYING]` or `(laughs)`. Anything weaker is stored in
`ocr_text` as a suggestion and shown on the capture page; Context stays empty
until the owner uses the suggestion or writes their own.

Defaults are a dry run of 10 captures:

```sh
bun run ocr:backfill
bun run ocr:backfill --apply
bun run ocr:backfill --apply --limit 30 --max-runtime 240
bun run ocr:backfill --apply --limit 30 --max-runtime 240 --retry-failed
bun run ocr:backfill --apply --limit 30 --retry-suggested
bun run ocr:backfill --capture-id <uuid> --apply
```

There is no `--dry-run` flag; omitting `--apply` is the dry run. Other options
are `--lang eng|ind|eng+ind` (default `eng`), `--min-confidence`, and
`--max-weak-words`. The batch stops before starting another capture once
`--max-runtime` seconds have passed. `failed` and `empty` captures are not
retried unless `--retry-failed` is set; an unaccepted suggestion is only
re-read with `--retry-suggested`, which can replace `ocr_text` and promote it
to Context when the new reading passes every gate but never overwrites Context.
`dismissed`, `skipped`, and `applied` captures are never picked up again. Each
process holds at most one OCR slot.

Provenance is stored on the capture: `context_source` is `manual` or `ocr`, and
`ocr_status` is one of `pending`, `applied`, `suggested`, `empty`, `failed`,
`skipped`, `dismissed`, or `not_applicable`. Saving an OCR-filled Context
unchanged keeps `ocr`; editing it makes it `manual`; clearing Context marks the
capture `dismissed`; writing Context while OCR is still pending marks it
`skipped`. To roll back only autofilled values after a bad batch:

```sql
UPDATE captures
SET context_text = NULL, context_source = NULL, ocr_status = 'dismissed'
WHERE context_source = 'ocr';
```

That statement never touches Context with `context_source = 'manual'`. Review
the dry-run output before applying, then inspect a small applied batch before
installing the 5-minute cron from `deploy/cron/wordkeep-ocr`; see
`deploy/README.md` for the cron, log, and resource limits.

### SRT subtitle import

The Session and Inbox pages offer subtitle import from the shared **Import**
action: choose **SRT only**. The upload accepts a UTF-8
SubRip file up to 10 MB and 10,000 cues. Every non-empty cue becomes one `text`
Capture with `status = inbox`; dialogue that spans multiple lines keeps its line
breaks. Cue numbers are ignored, HTML/ASS markup is stripped, entities are
decoded, and the cue's start/end timestamps are stored on the Capture and shown
on its detail page. The import does not guess which cues are watermarks or sound
cues: empty or malformed blocks are skipped, everything else stays and can be
deleted later. A Session is optional; without one the cues land in the
ungrouped Inbox.

Cues are staged in `subtitle_imports` and `subtitle_cues` and copied into the
Inbox gradually by `bun run subtitle:import`, not during the HTTP upload.
Defaults are 30 cues per run, one cue every 2 seconds, and a 59-second runtime
limit, so a new cue arrives about every two seconds and a large film takes
roughly half an hour. Only one import is processed at a time; later uploads
queue behind it. Cue ids double as Capture ids, so retrying after a crash does
not duplicate a cue. The web page shows active imports, polls their progress,
and offers **Cancel import**; canceling stops future cues and leaves the cues
already in the Inbox untouched.

```sh
bun run subtitle:import
bun run subtitle:import --limit 30 --pace-ms 2000 --max-runtime 59
```

In local development, run one of these in a second terminal (or rerun it) while
the API is up; the shipped cron makes it automatic in production. Run the
worker on the API host with the production `.env`. The cron file in
`deploy/cron/wordkeep-subtitle-import` runs it every minute with `flock` and
`nice`; see `deploy/README.md` for installation, logs, and resource notes.

### Video frame import

The Session and Inbox pages also offer video import through the same **Import**
action. Choose **Server file** after uploading films over SFTP into
`VIDEO_INBOX_DIR` rather than through the browser, then choose the file and an
English subtitle source. Each cue becomes one image Capture in the Inbox,
with the cue text burned into the frame and stored as Context. Cues stay in film
order because every frame from one import shares an upload batch. See
[Upload a film from a phone](deploy/README.md#upload-a-film-from-a-phone) for
the SFTP and drop-folder steps.

The import accepts SDR video up to 1080p and text subtitle tracks such as
SubRip, ASS, and WebVTT. Image-based tracks such as PGS need an uploaded SRT
instead. The dialog skips forced and partial tracks, prefers a full English or
default text track, warns when the file only has forced tracks, and offers a
hardsub checkbox for films that already show their subtitles. A manual sync
offset is also available.

```sh
bun run video:import
bun run video:import --limit 1 --max-runtime 18000 --pace-ms 100
bun run video:import --requested-only --limit 2 --max-runtime 3600 --pace-ms 100
bun run video:cleanup
bun run video:frames
bun run video:frames --limit 2 --max-runtime 3000
bun run video:frames --dry-run
bun run video:inspect --file La.boum.1980.mkv
bun run video:frame-test --file La.boum.1980.mkv --limit 20
```

The worker runs outside the request path, resumes from completed cue rows, and
does not duplicate frames when restarted. A queued import waits for the nightly
batch unless you select **Run now**; the on-demand cron starts it within a
minute. The worker deletes the source video after a clean run; if any cue fails,
the source stays so **Retry failed** can run, then the scheduled cleanup removes
it after 48 hours. Frame images are ordinary captures, so curation, review,
export, deletion, and media cleanup behave exactly as they do for screenshots.
In production the shipped cron in `deploy/cron/wordkeep-video-import` runs the
requested imports every minute and the nightly batch at 01:00 with `flock`,
`nice`, and `ionice`; see `deploy/README.md` for the drop-folder permissions and
setup.

### Import from YouTube

The same dialog accepts a YouTube link. Paste a watch, share, or Shorts URL and
the API inspects it with yt-dlp, previews the English captions, and queues the
import. The worker downloads the subtitles and a video-only 480p or 720p stream
(480p by default), turns each cue into one image Capture, and deletes the
download after a clean run.
Creator captions are preferred. When a video only has auto-generated captions,
the original English track is used rather than a translated English variant.
The import shows a warning, marks every frame with the `subtitle_auto` context
source, and adds an auto-caption badge in the tile and details sheet. Each frame
also links to the exact YouTube timestamp. Auto-translated English tracks are
not imported in v1.

If YouTube asks the server to prove it is not a bot, open **Settings -> General
-> YouTube cookies** and upload a fresh Netscape `cookies.txt` exported from a
signed-in browser profile. The jar is stored on the server at mode `0600`,
replaced atomically, and never shown again. The import dialog links straight to
that card when authentication is required.

YouTube imports are limited to 360 minutes (6 hours), 8 GB, and 720p SDR, and
only one active import per video is allowed. Each import can download at 480p
(default) or 720p; quality only affects the stored stills because the text
always comes from subtitles. A failed cue keeps the download for the usual
48-hour retry window; retrying reuses it instead of downloading again.
Timestamp-only imports skip the video download entirely, which is the cheapest
way to study a multi-hour podcast.
Playlists, live streams, and private or age-restricted videos are rejected with
a clear error. See [the deployment runbook](deploy/README.md#import-from-youtube)
for yt-dlp, Deno, cookies, directory, and environment setup.

The dialog's **Capture frames now** checkbox is on by default. Clear it to
import timestamps only: the worker downloads the captions but no video, and each
cue becomes a `moment` Capture with its cue text, subtitle timing, and YouTube
link. A moment shows the video's YouTube cover, a play button, and its rounded
cue-start chip instead of a saved image; the cover is hotlinked from YouTube and
adds nothing to storage. On the capture page choose **Generate
still frame**, or select moments in the Inbox or a Session and choose **Generate
stills**. The `video:frames` worker downloads a section around the timestamp,
falls back to the full video when needed, burns the saved cue subtitle, stores
the WebP, and turns the moment into an image. The source video is deleted again
after the run. If YouTube's thumbnail cannot load, the cover falls back to the
ink panel and the moment still works.

Adjacent Moments from the same import and Session can be folded with **Merge
moments** in Curation details, or by selecting them in the Inbox or a Session and
choosing **Merge**. The selection action appears only when the chosen cues are
contiguous, share one import and Session, and have not been merged before; the
earliest cue stays as the target. The merge keeps their cue text, ranges, Context,
and linked terms, and never generates a still. Generate one afterward if you
want it; splitting the merged moment discards that still and restores the
source Moments. Image Frames use the same merge flow, but a merge cannot mix
images and Moments. See
[the deployment runbook](deploy/README.md#timestamp-only-imports-and-on-demand-frames)
for the worker cron and queue inspection.

A term linked from a merged image frame remembers that frame, so Review, Term
detail, Quick Review, Session terms, and search results open on it and let you
slide through the rest of the moment. Term detail uses the encounter's frame for
its hero image, Session terms previews it, and capture links from Session terms,
Term detail, Review, Quick Review, and search carry `?frame=<frameId>` so capture
detail starts on the same frame. The context line stays the merged moment's
Context while the carousel or viewer moves.

Encounters resolve their frame from the term and context, whether or not one was
stored when the encounter was created. The surface form and canonical form are
matched against each frame's subtitle text first; when several frames contain
the form or none does, the encounter's anchored paragraph and capture Context
choose a single strongest frame. Exact context text and whole-phrase containment
score above partial token overlap, and only a unique strongest match above the
threshold is used. A confident match corrects a stale stored frame, such as a
default primary frame saved before frame-aware links; otherwise the stored frame
is kept, and ties or weak evidence fall back to the primary frame instead of
guessing. To persist confident matches for legacy encounters, run the backfill on
the API host:

```sh
bun run encounters:backfill-frames
bun run encounters:backfill-frames --apply
```

Omitting `--apply` is the dry run. The script uses the same resolver, writes
only confident non-primary matches, reports ambiguous encounters with their
candidate frames, and never touches encounters that already point at a frame.

### Stitching split subtitle cues

A subtitle cue is a display unit, not a sentence unit, so one sentence can span
two Frames or Moments. In **Curation details** for a video Frame or Moment, the
Context field shows the nearest previous and next cues from the same import,
with their timestamps. **Add previous cue** and **Add next cue** extend the
existing Context with smart spacing and drop words repeated by rolling
captions; the form becomes dirty and the normal Save flow persists it. Both
captures stay in the archive. This is not a Capture merge: the other capture,
its timestamp, and its encounters are never removed. SRT text Captures keep
their cue text in `textContent` and are unchanged. The API reads at most three
cues on each side and returns 404 when a Capture has no cue. The merge control
next to the helper only offers same-kind cues, so stitching remains available
across image Frames and Moments but a merge never mixes them.

### Import a film straight from the phone (PWA)

The web app can read a film from the phone's storage and send only subtitle
cues plus one WebP frame per cue. The film itself never reaches the server, so
this works when the phone has the film but the VPS or mobile quota does not.
The server still burns the subtitle overlay and creates the same image
Captures as a server-side import.

1. Open the Inbox or a Session on the phone, choose **Import**, then pick
   **From this device**. The installed PWA and a normal Chrome tab both work.
2. Pick the film. The dialog reads its duration and resolution locally, then
   seeks through it once to confirm that this device's browser can decode it.
   Files above 1920 × 1080 are refused; use the Termux client for those.
3. Choose the subtitle source:
   - **Embedded track** reads the text subtitle already inside the film. For
     MKV and WebM, the browser streams the Matroska clusters once in sequential
     chunks and collects the subtitle frames in memory, so a full track usually
     takes seconds. MP4, MOV, unusual codecs, and unsupported compression fall
     back to a pinned ffmpeg.wasm engine of about 33 MB; the browser caches it
     after the first download. English or the default full track is preferred,
     and forced or image-based tracks are called out.
   - **SRT file** uploads an external SubRip file (up to 10 MB) and skips the
     embedded reader or engine entirely. Use this for hardsubbed films,
     PGS/VobSub tracks, or a better subtitle.
   - After picking the film, **Extract all SRTs** reads every text subtitle
     track in one pass and downloads a ZIP with one `.srt` per track. The
     dialog lists each file with its cue count and first/last cue, skips
     image-based tracks, and offers individual downloads. Extraction runs
     locally in the browser; the Termux `srt` command below is a native
     alternative if you want to extract on the phone ahead of time and choose
     the full SRT under **SRT file**. The MKV is never uploaded for this step.
4. Optionally choose a Session, edit the source title, shift the sync offset,
   or mark the film as already hardsubbed. Then choose **Start import**.
   For MKV films whose video codec the browser can decode with WebCodecs
   (H.264, HEVC, VP8, VP9, or AV1), the dialog indexes the video samples once,
   decodes only the GOPs that contain subtitle cues, and captures each cue's
   frame without seeking a `<video>` element. Up to three captures and
   uploads run in parallel, and frames are still sent as 1280 px WebP. If one
   GOP stalls, it times out after 8 seconds, only that GOP uses the `<video>`
   path, and the next GOP gets a fresh decoder. Three timeouts within two
   minutes (even with successful captures between them) or two runtime
   failures fall back permanently to a pool of up to three hidden `<video>`
   elements, using fewer when the device cannot open more decoders. Indexing
   setup keeps its own longer 15-second deadline. Browsers without WebCodecs,
   other containers, and unsupported codecs still use the `<video>` path; the
   server still burns the subtitle overlay on every frame.

Progress shows how many frames are settled. Keep the screen open while it
runs; Chrome may throttle a background tab. If the tab closes, reopen the
dialog and choose the same film to continue from the remaining pending cues. A
finished import with failed cues also offers **Retry failed cues**.

The dialog needs a browser context that can decode the film. MKV or MP4 with
H.264 video and AAC audio is the baseline; HEVC and AV1 depend on the phone's
hardware decoder, and DTS, TrueHD, or AC3 audio can make the browser refuse an
otherwise supported video track. The preflight check catches this before
anything is uploaded. The Termux client below remains the fallback for
unsupported codecs, image subtitles, and films above the resolution limit.

Production serves the pinned ESM `ffmpeg-core.js` and `ffmpeg-core.wasm` from
the API origin at `/static/ffmpeg/0.13.0/esm/`. The wasm file is 33.1 MiB, so it
cannot go through Cloudflare Pages' 25 MiB per-file limit; see
[Deploy the frontend to Cloudflare Pages](#deploy-the-frontend-to-cloudflare-pages).

### Import a film straight from the phone (Termux fallback)

The PWA importer above is the primary phone path. Use this client when the
browser cannot decode the film, when the subtitle is image-based, or when the
film is above the PWA's 1920 × 1080 limit.

The SFTP flow keeps a copy of the film on the VPS. When mobile quota or server
disk makes that unattractive, the Termux client extracts frames on the phone and
uploads only the WebP frames. The server still burns the subtitle overlay, so
the result is identical to a server-side import. The film itself never leaves
the phone.

1. Create a personal API key. In the web app, open the account menu in the top
   right, choose **Settings**, then the **General** tab, **Termux API keys**,
   and **Create key**. The token is shown once; copy it straight away.

   If you cannot open the web app, create the key on the API host instead:

   ```sh
   cd apps/api
   bun run api-key:create --username=YOUR_NAME --label="Pixel 7"
   ```

   Either way the key has the `video_import` scope, can only reach the remote
   import endpoints, and is stored as a SHA-256 hash. The same dialog lists your
   keys and revokes them immediately.

2. Install the tools in Termux and copy the script from the repo:

   ```sh
   pkg install nodejs ffmpeg
   # from your computer:
   scp apps/api/scripts/termux-video-import.mjs phone:/storage/emulated/0/Download/
   ```

3. Point the client at the API. Set these values once per shell:

   ```sh
   export WORDKEEP_API_BASE=https://api.example.com
   export WORDKEEP_API_KEY=wk_...
   ```

4. List the subtitle tracks before a long run. This command runs entirely on the
   phone and needs no API key:

   ```sh
   node termux-video-import.mjs tracks "/storage/emulated/0/Movies/La.boum.1980.mkv"
   ```

   The output shows every track with its language, codec, flags, cue count, and
   first and last cue:

   ```text
   Subtitle tracks:
     [2] eng · subrip · "English (Forced)" · text, forced
         12 cues · 00:12:04 → 01:28:51  ⚠ sparse/partial
     [3] eng · subrip · "English" · text, default
         1,204 cues · 00:00:42 → 01:38:07
     [4] ind · hdmv_pgs_subtitle · image
         image-based; use --srt <file>

   Recommended: track 3 · eng · "English" · 1,204 cues
     node termux-video-import.mjs import "La.boum.1980.mkv" --track 3
   ```

   A full film normally has hundreds or thousands of cues spread across its
   runtime. A forced track only translates signs, songs, and foreign dialogue,
   so it has very few cues and often starts late. `tracks` skips those tracks
   when it recommends one, and `import` does the same: it prefers a full
   English or default text track and never auto-selects a forced or partial
   track. `--track <index>` always wins, even for a forced track. Add `--json`
   for machine-readable output.

   To extract every text subtitle track to its own `.srt` file without
   importing yet, use `srt`. It needs no API key either:

   ```sh
   node termux-video-import.mjs srt "/storage/emulated/0/Movies/La.boum.1980.mkv"
   ```

   The files are written next to the film, or to `--out-dir <dir>`. The table
   shows each track's cue count, first and last cue, and output filename;
   image-based tracks and failed tracks are reported without stopping the rest.
   For manual checking, the SRT with the most cues is listed as the longest:

   ```text
   Subtitle tracks:
     [2] eng · subrip · "English (Forced)" · text, forced
         12 cues · 00:12:04 → 01:28:51  ⚠ sparse/partial → La.boum.1980.track2.eng.srt
     [3] eng · subrip · "English" · text, default
         1,204 cues · 00:00:42 → 01:38:07 → La.boum.1980.track3.eng.srt
     [4] jpn · hdmv_pgs_subtitle · image
         skipped: Image-based subtitle track; skipped.

   Wrote 2 SRT files to /storage/emulated/0/Movies.
   Longest: track 3 · 1,204 cues → /storage/emulated/0/Movies/La.boum.1980.track3.eng.srt
   Next: choose SRT file in WordKeep and pick the SRT you want.
   ```

   Then import the film in the web dialog with **SRT file** and pick the `.srt`
   you want. Add `--json` for machine-readable output.

5. Start an import. The simplest form sends the frames to the Inbox:

   ```sh
   node termux-video-import.mjs import "/storage/emulated/0/Movies/La.boum.1980.mkv"
   ```

   To place the frames in a Session, add its UUID:

   ```sh
   node termux-video-import.mjs import "/storage/emulated/0/Movies/La.boum.1980.mkv" \
     --session 123e4567-e89b-12d3-a456-426614174000
   ```

   `--session` is optional. Find the UUID in the web app: open **Sessions**,
   select the session, and copy the last part of the URL
   (`/sessions/<uuid>`). You can also list sessions with the API using a login
   cookie, because an API key is limited to the `video_import` scope:

   ```sh
   curl -s -c cookies.txt \
     -H 'content-type: application/json' \
     -d '{"email":"YOUR_EMAIL","password":"YOUR_PASSWORD"}' \
     https://api.example.com/api/v1/auth/login

   curl -s -b cookies.txt \
     'https://api.example.com/api/v1/capture-sessions?limit=20'
   ```

   The response contains `sessions[].id`. If the UUID does not exist, the API
   returns `404 CAPTURE_SESSION_NOT_FOUND`.

   The script probes the file, picks the best full text track, extracts the
   SRT, and prints the selected track, cue count, and first and last cue before
   it uploads anything. It then samples one frame per cue with the same
   two-stage seek as the server worker, converts the frame to WebP, and uploads
   it. If the track looks forced or sparse, stop with Ctrl+C, run `tracks`, and
   retry with `--track <index>` or `--srt <file>`.

6. Resume, inspect, or cancel at any time:

   ```sh
   node termux-video-import.mjs resume "/storage/emulated/0/Movies/La.boum.1980.mkv"
   node termux-video-import.mjs status "/storage/emulated/0/Movies/La.boum.1980.mkv"
   node termux-video-import.mjs cancel "/storage/emulated/0/Movies/La.boum.1980.mkv" --remove-frames
   ```

   Progress is stored under `~/.wordkeep/video-imports`. `resume` retries failed
   cues, and `--import <id>` works when the state file is gone. `status` and
   `cancel` accept `--import <id>` without a video path; `resume` still needs the
   video path so it can extract frames. The client keeps a Termux wake lock
   while it runs. The film is never uploaded, so the phone can keep or delete it
   afterwards.

#### Termux options

| Option | Description |
| --- | --- |
| `--session <uuid>` | Put the frames in an existing Session. Omit it to send them to the Inbox. |
| `--srt <file>` | Use an external SRT instead of an embedded subtitle track. |
| `--track <index>` | Use a specific subtitle stream. The index is the ffprobe stream index, not the position in the subtitle list. Run `tracks` to see the indexes. |
| `--offset-ms <n>` | Shift all cue timings by `n` milliseconds. Negative values make subtitles earlier. |
| `--hardsub` | The film already has burned-in subtitles. Same as `--no-burn`; cue timings still come from an embedded text track or `--srt`. |
| `--no-burn` | Do not burn subtitles onto the frames. Alias for `--hardsub`. |
| `--title <text>` | Source title stored with the import and shown on the frames. |
| `--device-name <name>` | Device label stored on the server. Defaults to the hostname. |
| `--pace-ms <n>` | Pause between frames. Defaults to 250 ms; use `0` for a fast run. |
| `--fresh` | Start a new import even when a saved import exists for this film. Cancel the old import first if it is still active. |
| `--no-retry` | With `resume`, leave failed cues alone instead of retrying them. |
| `--state-dir <dir>` | Where to store resume state. Defaults to `~/.wordkeep/video-imports`. |
| `--import <id>` | Use an import id when the state file is missing. |
| `--remove-frames` | With `cancel`, also delete the frames that were already uploaded. |
| `--out-dir <dir>` | With `srt`, write the `.srt` files here. Defaults to the folder containing the film. |
| `--json` | With `tracks` or `srt`, print machine-readable JSON. |
| `--api-base <url>` | API origin. Overrides `WORDKEEP_API_BASE`. |
| `--api-key <token>` | API key. Overrides `WORDKEEP_API_KEY`. |

The create-time options (`--session`, `--srt`, `--track`, `--offset-ms`,
`--hardsub`, `--no-burn`, and `--title`) only apply when the script creates a
new import. `resume` uses the cues and settings already stored on the server.

Remote imports share the inbox limits: SDR only, up to 1080p, text subtitle
tracks, and 10,000 cues. Each frame is capped at 8 MB, and a 1280px WebP is
normally a few hundred kilobytes. The server renders the overlay with the
bundled Roboto font.

If a command fails, check these common messages:

- `No text subtitle track was found` — the film has no text subtitles. Pass
  `--srt FILE`.
- `Only forced or partial subtitle tracks were found` or
  `SUBTITLE_TRACK_FORCED_ONLY` — the film only has forced or partial text
  tracks. Run `tracks` to compare cue counts, then pass `--track <index>` to use
  one anyway or `--srt FILE` with full subtitles.
- `Subtitle track N was not found` — the index is wrong. Run `tracks` to see the
  real ffprobe stream indexes.
- `This track looks forced/partial` or `This subtitle looks sparse` — a warning
  shown before upload. Stop with Ctrl+C, run `tracks`, and retry with a fuller
  track or `--srt FILE`.
- `HDR video is not supported yet` — convert the film to SDR first.
- `exceeds the 1080p limit` — downscale the film to 1080p or lower.
- `401 UNAUTHORIZED` — the API key is missing, revoked, or expired. Create a new
  key.
- `409 VIDEO_IMPORT_ACTIVE` — another import of the same film is still running
  on this device. Finish or cancel it first.
- `404 CAPTURE_SESSION_NOT_FOUND` — the `--session` UUID does not exist. Copy it
  again from the Sessions page.

The capture list defaults to `status=inbox` and `limit=20`, orders results from
newest to oldest, and returns a `nextCursor` when another page exists. Each list
item and capture detail response contains a short-lived `imageUrl` backed by the
same bounded display image. Neither response exposes private object keys or
content hashes.

## Migration workflow

Edit the Drizzle schema under `apps/api/src/db/schema/`, generate a migration,
review the SQL, and apply it in a controlled deployment:

```sh
bun run db:generate
bun run db:check
bun run db:migrate
```

Commit generated SQL and metadata under `apps/api/drizzle/`. Never use
`drizzle-kit push` against production.

Migration `0018_daily_gladiator` queues existing thumbnail objects in
`media_deletion_jobs` before dropping the thumbnail columns. After applying it,
run `bun run media:cleanup` (or let the scheduled cleanup run) to delete those
objects. Each invocation handles up to 1,000 jobs, so rerun it when a larger
library was queued.

## Backup and recovery

Before storing irreplaceable personal data, plan an encrypted `pg_dump` job with
an offsite destination. Keep daily, weekly, and monthly retention copies, and
monitor job failures and destination capacity.

The trial deployment has the optional `pg_dump` job disabled; the script and
local dumps remain in `deploy/backup/wordkeep-db-backup` and
`/var/backups/wordkeep`. See `deploy/README.md` for the target bucket and restore
steps. The R2 bucket is encrypted at rest; add client-side encryption if the
database needs protection from the R2 account as well.

Object storage is not backed up separately. `deploy/sync/wordkeep-r2-sync`
keeps R2 as an exact live replica of RustFS for failover. This is not a backup:
deletions and overwrites in RustFS propagate to R2. The ready-to-use failover
environment is `/etc/wordkeep/api.env.r2`. PostgreSQL dumps contain only
metadata and private object keys; they don't contain image bytes.

Test database restore and R2 failover regularly. Restore into a separate
database and verify login and representative records; never overwrite the
active production database while testing.

## Production safeguards

Before production use, complete these operational controls:

- Terminate HTTPS for the VPS API origin and keep Bun's listener private.
- Run the API under a service manager with automatic restart and graceful stop.
- Restrict PostgreSQL with a firewall and `pg_hba.conf`, or use an SSH tunnel
  for approved remote administration.
- Restrict S3 credentials to the private application bucket.
- Monitor API readiness, PostgreSQL health, disk space, and the R2 sync job.
- Test database restore and R2 failover before relying on either copy.

## Deploy the API to the VPS

The API runs on the VPS as the dedicated `wordkeep` user on
`127.0.0.1:3100`. Caddy terminates HTTPS on ports `80` and `443`; Bun's listener
is never exposed publicly. Production layout:

- Code: `/opt/wordkeep` (cloned via a read-only GitHub deploy key, tracking
  `origin/main`).
- Environment: `/etc/wordkeep/api.env` (`root:wordkeep`, `640`), symlinked
  from `/opt/wordkeep/.env` so `bun --env-file=../../.env` resolves it.
- Service: `wordkeep-api.service` (systemd, auto-restart, enabled at boot).
  Logs: `/var/log/wordkeep/api.out.log` and `api.err.log`.
- Caddy: `/etc/caddy/Caddyfile`; the Cloudflare-proxied variant lives in
  `/etc/caddy/Caddyfile.proxied`.
- CI deploys with its own SSH key (`DEPLOY_*` GitHub secrets) and may only
  run `sudo /usr/bin/systemctl restart wordkeep-api.service`.

Host-level files and the full runbook are in `deploy/`. Keep only ports `22`,
`80`, and `443` open; PostgreSQL and Bun stay on loopback.

`GET http://127.0.0.1:3100/health/ready` must return `{"status":"ready"}` after
every deploy. The public endpoint is `https://api.wordkeep.my.id`.

### DNS and TLS modes

- **Mode A (default):** `api.wordkeep.my.id` is an A record for the VPS public
  IP with Cloudflare proxy disabled. Caddy obtains and renews a public Let's
  Encrypt certificate automatically.
- **Mode B:** enable the Cloudflare proxy and use a Cloudflare Origin
  Certificate with `/etc/caddy/Caddyfile.proxied`. Set SSL/TLS to Full
  (strict). This keeps the origin IP private without Cloudflare Tunnel.

Keep port `80` open in both modes: Mode A needs it for ACME validation, and
Mode B uses it for redirects and a quick return to Mode A.

### CI/CD

`.github/workflows/ci.yml` runs on every pull request, push to `main`, and
manual dispatch with Bun `1.5.0`:

```text
bun install --frozen-lockfile
bun run typecheck
bun run test
bun run build
```

Pushes to `main` and manual dispatches continue to the `deploy-api` job
(`production` environment), which pulls `main` on the VPS, reinstalls, runs
`bun run db:migrate`, restarts the service, and checks `/health/ready`.

Required GitHub secrets: `DEPLOY_HOST`, `DEPLOY_PORT`, `DEPLOY_USER`,
`DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS`. Database and S3 credentials live
only in `/etc/wordkeep/api.env` on the VPS, never in GitHub Actions.

## Web workflow

The React interface uses Tailwind CSS and shadcn/ui components. It ships six
visual skins — **Album** (the default: the strict neubrutalist sticker album —
off-white graph paper, 3px black outlines, hard zero-blur shadows, square
corners, and flat canonical stickers in both registers), **Sakura** (a Japanese
study journal of petal paper, rose ink, and a matcha signal by day; a plum-navy
Yozakura night with dusty rose and lantern light; and a living layer of swaying
branches, blossoms, and drifting petals), **Claude** (clean white paper, a #fafafa sidebar, white sheet cards, an ink action, one terracotta spark, serif statements, and a sidebar shell on desktop with a swipeable drawer on mobile), **Terminal** (hairline grid, mono
headings, lime and teal signal accents), **Broadsheet** (newspaper-white pages,
a blackletter masthead, serif headlines, hairline rules, news-blue links, and a
stop-press red for edition marks), **Cinema** (a projection room of warm black,
amber light, cream subtitles, and a velvet-red signal, with a sun-faded matinee
print for its light register) — each in light and dark. **Settings** (in the account
menu) gathers review goal and spacing, review cards, appearance, pronunciation
voice, page zoom lock, install, start page, and Termux API keys into four
sections. The **Appearance** section switches skin and register; the choice is
saved on the device. It also carries a device-local, best-effort page zoom lock
that stops pinch and Ctrl + scroll zoom where the browser allows it; browser
menu zoom, keyboard shortcuts, and accessibility zoom still work. A saved skin
is kept on existing devices; Album is the fallback only when no valid skin is
stored, and a retired skin maps to its closest living relative (Editorial
visitors land on Broadsheet; Studio and Midnight visitors land on Claude). It supports login, optional Capture Sessions, concurrent multi-file
upload, single text or split-text capture, capture filtering and selection,
permanent deletion,
draft curation, explicit status changes, term search and creation, encounter
creation or removal, batch import of pasted AI vocabulary results, chronological
term timelines, cross-encounter search, deliberate reviews kept separate from
natural history, and personal statistics. On a PDF page capture or a long text
capture, **Build thread** splits the page into editable ordered paragraphs
(`p1`, `p2`, …); each paragraph has **Add term**, **Paste AI result**, **Copy
AI prompt**, a **Read aloud** control (speaks the paragraph with the current
word highlighted
in yellow), and **Add translation** (manual inline Markdown translation shown
below the paragraph, editable or removable, independent of the capture-level
translation; a long translation collapses to a preview with **Show full
translation** and expands with **Show less** at the top), terms
added from it are grouped beneath it, and unanchored terms stay page-level.
Paragraph deletion confirms when linked terms exist and keeps those encounters
as page-level terms; paragraph-scoped prompts use only that paragraph's text and
vocabulary suggestions, while the whole-page prompt is unchanged. Anchored
encounters use their paragraph text as context in term detail, Review, Quick
Review, notifications, Session terms, search, and usage prompts. The capture
action rail and each Thread paragraph also offer **Paste AI result**: paste a
copied AI answer, preview and edit the section 1 translation and the `###`
items from section 2, and see each item as new, existing, or duplicate before
importing. Opening the dialog reads the clipboard once and fills the answer
automatically only when it parses as an AI result (a section 1 translation or
section 2 items); plain text is ignored, a short status explains the result,
and manual paste remains available when clipboard access is denied. The
translation, meaning, and note Markdown editors open in Preview so formatted
Markdown is rendered immediately, and each item heading shows a pronunciation
button using the app's speech voice (hidden where speech synthesis is
unavailable). Section 1 Markdown (including its `## 1. Terjemahan Bahasa
Indonesia` heading) saves to the capture's translation, or to the paragraph's
translation when started from a Thread paragraph; it is checked by default,
can be edited or skipped, and warns before replacing an existing translation,
and a section 1-only paste can save the translation by itself. `Canonical form`
(falling back to the heading) becomes the term, `Exact form shown` the form
shown, and `Part of speech` is normalized to the base options (an unrecognized
or bare `idiom` label falls back to unspecified with a warning); every other
item field stays in the meaning as Markdown except item-level `Catatan` /
`Note` fields, which become the encounter note and are not copied from section
4. Existing terms match by normalized canonical form and part of speech, and
the preview can choose another same-form candidate or create a new term;
duplicates at the same capture frame and Thread paragraph anchor are skipped,
imported encounters start as `unknown`, and encounters plus translation are
saved in one transaction. Review shows
each term once per review
round and keeps a saved review out of the random pool for its configured review
spacing (seven days by default); the empty state explains when a recent-review
override is available. A Session can be reviewed from its detail page with only
the Terms encountered there, and that scoped round can respect or ignore the
global spacing. You can use **Sessions** to group one
source or **Inbox** to work across every Session, and select either as the
default landing page. Pin a Session to keep a daily book or long-running
source above newer Sessions without touching its updated time, and search the
Sessions page or picker by name and source metadata. Term names inside a
capture link to their timeline, and the Stats
page reports learned terms, slipping terms, review health, and a quiet activity
record with 7-day, 30-day, and 12-month presets, a calendar year picker, and a
custom multi-year range (captures, curation, new terms, encounters, and
reviews), where every encounter carries a recognition and a skipped rating is
stored as unknown. Press `/` anywhere
outside a text field to focus term search, `?` for the shortcut list, and `Esc`
to close it; shortcuts never fire while typing. On capture detail, the left and
right arrow keys move through the queue, while `Ctrl/Cmd + C`, `E`, `A`, and `D`
mark the capture curated, open Edit details, open Add term, and ask to delete
it. Pressing `Ctrl/Cmd + E`, `A`, or `D` again closes that sheet or dialog, and
`Ctrl/Cmd + S` saves while Edit details is open. Those Edit details keys work
inside its fields, including before validation errors are resolved; in Add
term, `Ctrl/Cmd + A` stays native Select All when its field has text. Capture
shortcuts stay quiet while an unrelated sheet, dialog, menu, or nested overlay
is open, and `Ctrl/Cmd + C` leaves a selected passage to normal Copy.

On the **Inbox** and **Session** pages, press and hold a capture to start a
selection, then tap other captures to add them. The floating action bar deletes
the selection after confirmation, and the Session bar also offers **Detach**.
When exactly one selected capture is not already in progress, **In progress**
moves it there, clears the selection, and returns focus to the list header; a
failed move keeps the selection so it can be retried. The bar's **Select all**
picks every capture loaded so far (20 per page);
**Load more** adds more captures to the list, and choosing **Select all** again
includes them. **Deselect all** clears the selection without leaving the mode.
On a phone, the bar replaces the workspace pill so the two controls never stack;
on desktop, it floats at the bottom center. The **Select** button opens the same
mode without a hold.

On the **Sessions** page, choose **Select** or press and hold a Session card to
select one or many Sessions. Tapping a card toggles its selection without
opening it, and the bar offers **Select all** / **Deselect all**, Delete, and
Cancel. Selection applies to the current search results or all loaded list
pages; changing the search query, pressing Escape, or tapping outside the
selection clears it. The **Keep captures** and **Delete everything** choice
applies to every selected Session, with the number of Sessions and captures
shown in the confirmation. Success clears the selection, refreshes Sessions and
captures, and shows a toast; a failure keeps the selection and reports the
error. On a phone, the bar replaces the workspace pill, matching capture
selection.

On the Inbox and Session grids, a capture that is not from YouTube and has
Context can loop that Context aloud. Hover or focus a card to reveal its speaker
control, or double-click or long-press the card; the same gesture or control
stops the loop. In selection mode, tapping a card's media starts its Context
loop and tapping it again stops it, so selecting another capture replaces the
reader; opening selection mode or choosing **Select all** stays silent until a
card is tapped. Deleting the looping capture stops playback after the delete
succeeds, while deleting other captures leaves it running. The capture detail
summary and Context editor offer the same control. The loop reads the saved
Context at the read-aloud speed with the device-local pronunciation voice, and
ignores an unsaved Context draft. Only one capture loops at a time, YouTube
captures (including imported YouTube Frames) keep their own player instead, and
leaving the Inbox, Session, or capture page stops playback.

YouTube captures with cue timing play their video when selected, matching the
way a passage starts its Context loop. In selection mode, tapping such a card's
media starts its sound-on moment preview and tapping it again stops it, so
selecting another capture replaces the player; opening selection mode or
choosing **Select all** stays silent until a card is tapped. Deleting the playing capture stops the video
after the delete succeeds, while a failed delete leaves it running. Hover,
focus, and double-click open the same preview outside selection mode, and only
one moment preview is mounted at a time.

The **Session terms** page is a reading flow. On image and moment captures each
row shows the resolved Context (anchored paragraph first, then capture Context)
with a read-aloud control, and shows the capture-level Translation in
expandable Markdown when present. Image previews open the zoom viewer on
double-click or double-tap, or from the **Enlarge image** button, while a single
click still opens capture detail; closing the viewer returns focus to the
trigger. A merged image preview shows the frame the encounter came from with a
`1 / N` badge, and its viewer opens on that frame and slides through the rest
with swipe, chevrons, or ←/→ while at 100% zoom. Opening capture detail from a
row carries the same frame in its link so the capture page starts there. The topmost visible row is saved on the server per Session and sort
after scrolling settles, then restored on return — including on another device
or the next day — by fetching pages until the saved encounter appears,
scrolling to it, and briefly highlighting it. The page also remembers the
last sort chosen for each Session on the server: entering without `?sort=`
resolves the saved sort before loading the list and its reading position,
then replaces the URL with that sort; choosing a sort saves it immediately,
and an explicit `?sort=` still overrides the saved value for that visit. If
the saved sort cannot be loaded, the page falls back to `recent`. Searching
and restoring never write a position, and a missing saved encounter falls
back to the top before the next scroll replaces it.

**Copy AI prompt** on the Session terms page opens a dialog that turns a chosen
subset of the Session's collected terms into an essay or sentence prompt for
an external AI chat. Terms load only when the dialog opens, fetching every page
of the Session's term list (50 per page, alphabetical) and merging repeated
Encounters into one entry per Term with up to five unique plain-text contextual
meanings. With no search, the dialog loads every unique term in the Session;
while a search is active, it offers **Search results** (the default) or **All
session terms**. Scopes with up to 30 terms start with every term selected;
larger scopes start with none selected. The Terms section shows a checkbox per
term with its part of speech and meaning summary, a local search box filtering
canonical forms, parts of speech, and meanings, a `selected / 30` counter,
**Select all shown** (up to the limit), and **Clear**; changing scope keeps
selected terms still present in the new scope and drops the rest. The prompt
can be an **Essay** (optional topic and Short/Medium/Long length) or
**Sentences** (one sentence per term, at a CEFR level from A1 to C2, or Mixed
across levels for sentences), with an optional Indonesian translation. Only
selected terms are sent, in list order. Terms without a recorded meaning are
labeled unrecorded and treated as unanchored. Copying builds the prompt
client-side with no AI service call; success closes the dialog with a toast,
and clipboard failure keeps it open with an error. The dialog reuses the stored
usage-prompt CEFR level, falling back to B2 in Essay mode when the saved choice
is Mixed.

The web app is an installable PWA. `apps/web/scripts/generate-icons.py` writes a
manifest for every skin and register under `public/manifests/`, with matching
192/512, maskable, and apple-touch icons; the active skin swaps the manifest
link before paint, and the default `public/manifest.webmanifest` is Album light.
Wordspark is the mark for every skin except Sakura; Sakura uses a dedicated
five-petal blossom with a deep ink center. The PWA declares standalone display
and a Web Share Target at `/share`, while `public/sw.js` stashes shared
screenshots in IndexedDB and caches only the static app shell and identity
manifests (never API responses or capture media). Sharing from another Android
app lands on `/share`, which uploads each file to the inbox through the normal
authenticated upload flow. An installed app's icon belongs to the
operating system: changing the skin updates the manifest used by the next
install, but an icon already on the home screen does not change until the app is
reinstalled or re-added. Android may refresh it on an update; iOS keeps the
static apple-touch icon. Run `python3 apps/web/scripts/generate-icons.py` to
rewrite the manifests, favicons, PWA icons, and React path modules.

## Deploy the frontend to Cloudflare Pages

Create a Cloudflare Pages project with `apps/web` as its root directory. Use
`bun run build` as the build command and `dist` as the output directory. The
checked-in `_redirects` file serves `index.html` for direct visits to React
routes such as `/captures/:captureId`.

The checked-in `apps/web/wrangler.toml` already names the Pages project
(`my-vocabulary-memory-system`) and points at `./dist`, so a command-line deploy
does not need either path repeated:

```sh
cd apps/web
bun run build
bunx wrangler login          # once per machine; opens a browser
bunx wrangler pages deploy
```

For a machine without a browser, set `CLOUDFLARE_API_TOKEN` to a token with
Cloudflare Pages edit permission and run the same deploy command. Never commit
the token or put it in `wrangler.toml`.

Set `API_ORIGIN` in the Pages production and preview environments to
`https://api.wordkeep.my.id`. Do not prefix the value with credentials or
include a path. The Pages Function
under `apps/web/functions/api/` streams same-origin `/api/*` requests to that
origin, including multipart uploads and `Set-Cookie` responses. `API_ORIGIN`
remains server-side and is not included in the browser bundle.

The phone importer's embedded-subtitle engine is not part of the Pages bundle.
MKV and WebM text tracks are read directly in the browser, so they never need
the engine; it is the fallback for MP4, unusual codecs, and subtitle frames with
an unsupported compression or encryption. On the API host, install the pinned
core with:

```sh
sudo deploy/scripts/install-ffmpeg-core.sh
```

Production and preview builds read the checked-in
`apps/web/.env.production`, which sets
`VITE_FFMPEG_CORE_URL=https://api.wordkeep.my.id/static/ffmpeg/0.13.0/esm`.
Update that file to point at a different host; it is the durable source for Git
deployments because Cloudflare reconciles production plaintext variables from
`wrangler.toml`. A Pages variable still overrides it for one build. Caddy serves
those files with CORS and a one-year immutable cache. The ESM build is required
because `@ffmpeg/ffmpeg` loads its worker as a module worker. Do not copy `ffmpeg-core.wasm` into
`apps/web/public` or import it from Vite: it is 33.1 MiB and Cloudflare Pages
rejects individual files above 25 MiB. Development defaults to the same pinned
version on jsDelivr when the variable is unset; external SRT imports never
download the engine.

Set `API_PROXY_SECRET` to the same random value of at least 32 characters in
the Pages production and preview environments and in
`/etc/wordkeep/api.env`. The proxy uses this secret to authenticate the
original client address that it forwards for login rate limiting.

The API is served by Caddy at `https://api.wordkeep.my.id`. In the default
Mode A deployment the DNS record is DNS-only; enabling the Cloudflare proxy
later does not change the Pages Function or the browser origin. Keep Bun's port
private. The browser only communicates with the Pages domain; the Pages
Function communicates with the API origin server-side.

Attach the `wordkeep.my.id` custom domain to the Pages project so the PWA,
its manifest, and the share target all run on one HTTPS origin. After
deploying, verify installability and sharing on the live domain:

- DevTools → Application → Manifest reports no errors and lists the icons.
- DevTools → Application → Service Workers shows `sw.js` active.
- Install the app from the browser menu or the in-app install button.
- Share one screenshot and several screenshots from another Android app; each
  file arrives at `/share` and uploads to the inbox independently.
- Sharing while signed out keeps the files queued; signing in continues the
  upload from `/share`.
- Going offline still opens the installed shell; API and media requests are
  never served from cache.

## Next steps

The remaining comfort work is personal data import to complement the existing
export, and on-device testing of the installed PWA and share flow.
