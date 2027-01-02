# Domain context

This glossary defines the product language used in the API and interface.

## Capture

A Capture is a private screenshot, saved text passage, or video frame and its
optional curation metadata. A Capture can belong to one Capture Session or
remain ungrouped.

## Capture content lifecycle

An image or text Capture's content can be replaced or cleared in place without
deleting the Capture. Replacing an image uploads a new display image; replacing
text saves a new passage through the normal text update. Clearing removes the
saved image or passage while keeping the Capture row, status rules, Session,
Context, translation, personal note, source fields, dates, and linked
encounters. A cleared Capture has `hasContent = false` (`object_key = null` for
an image, `text_content = null` for text), stays visible in its lists, and can
receive new image or text content later. The Capture keeps its `kind`.

Replacing or clearing content also removes the Capture's Thread paragraphs;
encounters anchored to them fall back to page-level terms. OCR state and
content-specific fields reset: replacing an image clears old OCR suggestions
and PDF page metadata, or replaces the PDF metadata when supplied; clearing an
image resets `ocr_status` to `pending`. Image replacement or clearing queues the
previous stored object for deletion in the same transaction. An `inbox`
Capture moves to `in_progress`; other statuses stay unchanged. Re-uploading the
same image after it was cleared does not deduplicate against the emptied
Capture, while uploading an image already saved on another Capture is rejected
as a duplicate. Text is cleared through the content-clear operation; the
ordinary details update still requires non-empty text and never clears a
passage.

Raw YouTube Moments have no replaceable content, and merged image or moment
Captures must be split first so each source Capture returns before its content
changes. Permanent Capture deletion is unchanged and still removes the Capture
and its linked encounters.

## Text split

A Text split is the **Split into cards** mode of the Add text dialog. It turns
one pasted page into several text Captures, split by sentence (the default) or
by paragraph, where blank lines separate paragraphs and hard-wrapped lines
inside a paragraph are collapsed. Before saving, the owner can edit each card,
merge a card into the previous one, or exclude it. Kept cards are saved in
reading order as one upload batch with shared source metadata and an optional
Session, so they stay grouped in the Inbox and Session views. A split accepts up
to 50,000 characters in total, 200 cards, and 10,000 characters per card; each
card is an ordinary text Capture after it is saved.

## Thread

A Thread is an ordered list of paragraphs inside one Capture, shown as `p1`,
`p2`, …, `pN`. It is not a group of child Captures: the paragraphs live in
`capture_thread_items` and belong to the capture. Threads are offered for PDF
page Captures and long text Captures. Before saving, the owner reviews and edits
the automatic split; PDF pages split from text-span line geometry (or page text
when geometry is absent), and text Captures split on blank lines with
hard-wrapped lines collapsed and very long blocks grouped by sentence. A Thread
holds at most 200 paragraphs of up to 10,000 characters each.

An Encounter can be anchored to one paragraph through a nullable
`encounters.thread_item_id`. Anchored encounters are grouped beneath their
paragraph on the capture detail page; unanchored encounters remain page-level.
The capture's Context, translation, and personal note stay capture-level. Each
paragraph may also carry its own manual translation in
`capture_thread_items.translation` (Markdown, up to 10,000 characters),
independent of the capture-level translation. On the capture detail page a
paragraph's translation is added, edited, or removed inline, and the Read
aloud control speaks the paragraph with the current word highlighted. Deleting a paragraph clears its encounters' `thread_item_id` (foreign key
`onDelete: "set null"` after confirmation), so those encounters remain on the
Capture as page-level terms. When an Encounter resolves its context, anchored
paragraph text comes first, then frame context, then capture Context; the same
precedence applies in capture detail, term timelines, Review, Quick Review,
notifications, Session terms, search, and usage prompts. A paragraph's **Copy AI
prompt** uses only that paragraph's text, mirrors the text-capture prompt, and
suggests vocabulary from that paragraph; the whole-page prompt is unchanged. A
paragraph also offers **Paste AI result** to import its vocabulary items
directly; see **AI result import**.

## Frame

A Frame is an image Capture created from one subtitle cue in a video import.
The frame has the cue text burned into the image and stored as its Context, with
`context_source = "subtitle"`. Its cue start and end times are stored for
display, OCR is skipped (`not_applicable`), and it has no content hash because
frame extraction is never deduplicated. Frames are ordinary Inbox captures:
they use the normal upload batch, curation, review, export, and deletion paths.
Adjacent Frames from one video import can be folded into a single Capture; see
**Merged frames and moments**.

## Moment

A Moment is a timestamp-only Capture created from one subtitle cue when a video
import skips frame extraction. It keeps the cue text, subtitle timing, and
YouTube source URL, and shows a player instead of an image. Its cover is the
video's own YouTube thumbnail, hotlinked rather than stored, with the cue start
on a rounded chip; generating a still replaces that cover. A still can be
generated later with **Generate still frame**, or in bulk with **Generate
stills**; the worker downloads the timestamp, burns the saved cue subtitle,
stores the WebP, and turns the Moment into an image Capture. Adjacent Moments
from one import can be merged; see **Merged frames and moments**.

## Merged frames and moments

Merging folds adjacent captures of the same kind from one video import into one
Capture. Image Frames produce a slideable image carousel. Moments stay
timestamp-only after the merge: their folded cue rows have no media, the merged
Capture has no image, and no still is generated automatically. The current
Capture keeps its row (and, for image Frames, its display image), while every
folded source Capture is stored as a frame row in `capture_media` and then
removed from the Inbox. The
merged Capture's timestamps span the union of every frame (`start = min(start)`,
`end = max(end)`), its Context is stitched in subtitle order, and translations
and personal notes from source frames are appended with their timestamp ranges.
Encounters linked to a source move to the merged Capture with provenance so they
can return to their frame. An Encounter resolves its frame from its term and
context: the surface form and canonical form are matched against each frame's
subtitle text, and when several or no frames match, the anchored paragraph and
capture Context choose a single strongest frame. Exact context text and
whole-phrase containment score above token overlap; a confident match corrects a
stale stored frame, otherwise a stored frame is kept and ties or weak matches
fall back to the primary frame. The API returns this `frameId` from term detail,
Session terms, Review, Quick Review, and search, and frame-aware capture links
carry `?frame=<frameId>` so capture detail opens on the same frame.

Only a video-import Frame or Moment can be a merge target or source, all
captures must share one import and Session, and the selected cues must be
adjacent. A merge cannot mix kinds: it is either all image Frames or all Moments,
and text Captures never merge. An Inbox target moves to `in_progress`. A target
accepts one merge until it is split, so the reverse operation stays
unambiguous. Curation details merges one capture at a time; selecting two or more
captures in the Inbox or a Session offers the same merge only when those rules
hold, with the earliest cue in story order as the target and a short hint
explaining an invalid selection. Splitting restores every source Capture with its pre-merge media,
Context, timestamps, translation, note, status, and encounters, and returns the
target to its pre-merge state; edits made to the merged Context, translation, or
note after the merge are discarded. If a still was generated for a merged
Moment, splitting discards that generated image and restores the image-less
source Moments.


## Context stitching

Context stitching extends one Frame's or Moment's Context with the cue before or
after it in the same import. The owner starts it from Curation details; only
`context_text` changes, the other Capture stays untouched, and saving records
`context_source = "manual"`. Nearby cues are read from `video_cues` or
`subtitle_cues`; no Capture is merged or deleted. The merge control next to the
helper only offers adjacent cues of the same kind, so stitching stays available
across image Frames and Moments while a merge never mixes them.

## Capture Session

A Capture Session, labeled **Session** in the interface, groups Captures from
one activity or source, such as an episode, chapter, article, game, or
conversation. It is distinct from an authentication session. The database and
TypeScript code use `capture_sessions` and `CaptureSession` to keep that
distinction explicit.

A Session's source metadata is optional. A Capture inherits any source field
that doesn't have a Capture-specific value. Detaching a Capture materializes
its effective source metadata before removing the association.

A Session can be pinned. Pinned Sessions sort before every unpinned Session,
most recently pinned first, then by their normal update order. Pinning or
unpinning changes only `pinned_at`; it never changes `updated_at`, so a daily
book that gains a page each day keeps its place without being marked as
recently edited. The Sessions page and the Session picker can search names and
source metadata, and search results report each Session's full status counts.

The Sessions page can select one or many Sessions with **Select** or
press-and-hold. Selection covers the current search results or all loaded list
pages; changing the query, pressing Escape, or tapping outside the selection
clears it, and **Select all** / **Deselect all** act on the loaded Sessions.
Bulk deletion calls `POST /api/v1/capture-sessions/bulk-delete` with 1 to 200
ids and `captureDisposition` `"detach"` or `"delete"`. The operation is atomic:
if any id is missing it returns `404` and changes nothing. `detach` keeps
captures, materializes their effective source metadata, clears session and
upload-batch links, and keeps encounters; `delete` queues media deletion jobs
for capture and frame objects, deletes the captures and Sessions (cascading
encounters, upload batches, and reader positions), and keeps canonical terms.
Success clears the selection and invalidates Sessions, captures, counts, and
activity; failure keeps the selection and shows the error.

A Session's terms list is one row per Encounter, sortable by newest linked or
alphabetical. Each row resolves Context as anchored paragraph text first, then
capture Context, shows it with the shared read-aloud control on image and
moment captures, and shows the capture-level Translation when non-empty;
paragraph translations stay on the paragraph card. A merged image Capture's row
shows the frame the Encounter came from with a `1 / N` badge, and its zoom
viewer opens on that frame and slides through the Capture's other image frames.
The list page returns `frameId` per entry and presigned `framesByCapture` per
page, and each row's capture link carries the resolved frame. The reader's place is stored
in `session_reading_positions` keyed by `(session_id, sort)`, with
`encounter_id` cascading on Session or Encounter deletion. Returning restores
that encounter by fetching pages until it is found, scrolls to it, and briefly
highlights it; restoring and active searches never write a position. A missing
or deleted marker falls back to the top of the list, and the next scroll
replaces it.

**Copy AI prompt** on the Session terms page builds a clipboard prompt for an
external AI chat from up to 30 selected terms in the Session or the active
search results (chosen in the dialog; search results default while searching).
Terms load on dialog open by paging the Session term list to the end (50 per
page, alphabetical), then deduplicating Encounters by Term and merging up to
five unique plain-text contextual meanings. The dialog lists each loaded term
with a checkbox, part of speech, and meaning summary, plus a local search box
filtering canonical forms, parts of speech, and meanings. A scope with 30 or
fewer terms starts fully selected; a larger scope starts empty. **Select all
shown** fills up to the limit, **Clear** empties the selection, and changing
scope keeps selected terms present in the new scope while dropping missing
ones; reopening resets to the defaults. The prompt can request one essay
(optional topic and Short/Medium/Long length) or one sentence per term at CEFR
A1–C2 (Mixed spans levels for sentences), with optional Indonesian translation;
only selected terms are included, in list order. Terms without meanings are
listed as unrecorded and treated as unanchored. No AI service is called. Copy
success closes the dialog with a toast; clipboard failure keeps it open with an
error. The chosen CEFR level shares the usage prompt preference, with Essay
falling back from a stored Mixed choice to B2.

## Inbox

The Inbox is a cross-Session workflow view of Captures by curation status. It
doesn't own or group Captures.

## Subtitle import

A Subtitle import is an uploaded SubRip (`.srt`) file whose non-empty cues are
staged in `subtitle_cues` and copied into the Inbox as ordinary text Captures.
One cue becomes one Capture, in cue order, and a cue's start and end times are
stored on that Capture for display on its detail page. The import never creates
Terms, meanings, or encounters, and it does not guess which cues are watermarks
or sound cues. A background worker inserts at most 30 cues per minute so a large
file arrives gradually; imports queue and are processed one at a time. Canceling
an import stops future cues but keeps the Captures already created.

## Video import

A Video import turns one film in the server drop folder into Frames. It reads a
text subtitle track or an uploaded SRT, stores the cues in `video_cues`, and
extracts one still per cue with the subtitle burned in unless the film is
already hardsubbed. The worker runs outside the request path and resumes from
completed cue rows. A queued import waits for the nightly batch unless the owner
selects Run now, which the on-demand cron starts within a minute. The worker
deletes the source video only after a run with no failed cues. Canceling stops
future cues; the owner may either keep the Frames already created or remove
them. The import never creates Terms, meanings, or encounters.

A remote Video import follows the same cue and Frame rules, but the film stays
on the owner's phone. The owner's Termux client extracts each frame and uploads
it; the API burns the subtitle and stores the frame. Automatic track selection
skips forced or partial tracks, which only cover signs and foreign dialogue,
and prefers a full English or default text track; an explicit track from the
phone always wins. The import stores that track index and language so progress
and summaries can show which subtitles produced the cues. A remote import is
owned by the API key that created it, is driven only by that client, and is
ignored by the server worker and its source-cleanup queries. Its source filename
is not a file in the server drop folder.

## Context

Context is the sentence, dialogue, source, or note that explains how a Term is
used in a Capture. It may be written by the owner, filled from OCR of the
capture's subtitle, or copied from a video cue. `context_source` records
`manual`, `ocr`, or `subtitle`; editing a generated value makes it manual, and
clearing Context leaves the capture `dismissed` from further background OCR. An
OCR suggestion that has not been accepted is stored separately and is not
Context.

A non-YouTube Capture with non-empty Context can read that Context aloud on a
loop. Inbox and Session cards offer the control on hover or keyboard focus, and
a double-click or long-press starts and stops it; tapping a card's media in
selection mode starts its loop and tapping it again stops only that loop, so
selecting another capture replaces the reader. Entering selection mode or
choosing **Select all** does not start audio by itself. The capture detail
summary and Context editor offer the same control. The loop reads the saved
Context with the device-local pronunciation voice and read-aloud speed, not the
unsaved editor draft. Deleting a Capture stops the loop only when that Capture
owns it, and only after the delete succeeds. YouTube captures, including image
Frames imported from YouTube, keep their own player and never start the loop.
Only one Capture loops at a time, and leaving the Inbox, Session, or capture
page stops it.

A YouTube Capture with cue timing instead plays its video when selected, the
same way a passage starts its Context loop: tapping its media in selection mode
starts the sound-on cue preview, tapping it again stops only that preview, and
selecting another Capture replaces it. Hover and focus previews already do this
outside selection mode. Entering selection mode or choosing **Select all** does
not autoplay a video, and deleting the playing Capture stops it only after the
delete succeeds. Only one cue preview is mounted at a time, and leaving the
grid closes it.

## OCR

OCR is local Tesseract transcription of the display image. The manual subtitle
reader lets the owner crop an image and place the reading in Context. A scheduled
backfill may fill an empty Context automatically only when the reading is
English, confidently read (mean confidence at least 60 with no weak words), 1–4
lines, at most 300 characters, contains letters, and is not a bare sound cue.
Weaker readings are kept as OCR suggestions and never become Context until the
owner accepts them.

OCR reads only stored display images and never text captures, never overwrites
manual Context, and never produces meanings, translations, tags, terms, or
recognition. Each image Capture carries an `ocr_status`: `pending`, `applied`,
`suggested`, `empty`, `failed`, `skipped`, `dismissed`, or `not_applicable`.

## Term

A Term is the canonical form of a word or phrase plus its part of speech. The
same spelling with a different part of speech is a separate Term, so `light`
as a noun and `light` as an adjective have independent timelines. An
unspecified part of speech is its own variant. Deleting its last Capture or
Encounter doesn't delete the Term.

## Encounter

An Encounter records one Term found in one Capture, optionally anchored to one
Thread paragraph. Every Encounter carries a recognition: when the rating is
skipped, the Encounter is stored as `unknown`. Deleting the Capture
cascade-deletes its Encounters; deleting an anchored paragraph only clears the
anchor, keeping the Encounter as a page-level term.

## AI result import

**Paste AI result** on the capture action rail or on a Thread paragraph turns a
copied AI answer into Encounters and a saved translation for that Capture (or
that paragraph) after the owner previews and confirms them. Opening the dialog
reads the clipboard once and fills the answer automatically only when the text
is a recognizable AI result — a section 1 translation or at least one section 2
item with recognized fields. Plain text and unrelated Markdown are ignored, a
short status explains the result, and manual paste still works when clipboard
access is unavailable or denied. It reads section
1's Markdown and the `###` item blocks in section 2 of the answer, ignoring
transport code fences and every other section. Section 1, including its
`## 1. Terjemahan Bahasa Indonesia` heading and the `Terjemahan Natural` and
`Terjemahan Kata per Kata` lists, becomes the Thread paragraph's translation
when imported from a paragraph, or the capture-level translation otherwise.
The preview shows the translation with an enabled checkbox and editable
Markdown; replacing an existing translation warns first, and unchecking skips
the update. The translation, meaning, and note Markdown editors open in Preview
so pasted Markdown is rendered immediately, with Write one click away; each
item heading also shows a pronunciation control beside it using the app's
speech voice, hidden where speech synthesis is unavailable. A section 1-only paste can save the translation without importing
Encounters. `Canonical form` (falling back to the `###` heading) becomes the
canonical Term, `Exact form shown` becomes the form shown, and `Part of
speech` is normalized to the stored base options. An unrecognized label or a
bare `idiom` is left unspecified with a warning. Every other item field,
including `Makna Kamus`, `Status Kamus`, `Contoh Penggunaan`, `Sinonim`,
`Antonim`, per-word breakdown, overall meaning, and unknown fields, is kept as
Markdown in the Encounter's meaning in context. Item-level `Catatan`,
`Catatan Konteks`, `Note`, or `Context note` becomes the Encounter note without
the label and is excluded from the meaning; section 4's context notes are never
copied. Imported Encounters start with recognition `unknown`.

The preview can edit fields and exclude items, and marks each as new, existing,
or duplicate. An item matches an existing Term by normalized canonical form and
normalized part of speech and reuses it; the owner can instead choose another
same-form candidate or create a new Term. An Encounter already linked to the
same Term at the same anchor (the same `capture_media_id` and
`thread_item_id` combination) is skipped, including duplicates within the
batch. The server imports the Encounters and saves the translation in one
transaction, creating missing Terms and skipping duplicates; an inbox Capture
moves to in progress when an Encounter or translation is saved. The app never
calls an AI service: the owner pastes the answer explicitly.

## Review

A Review is a deliberate check-in on a Term, stored in `term_reviews` apart
from natural Encounters. Reviews never rewrite encounter history and never
feed Learned/Slipping classification, recognition sequences, encounter totals,
or term encounter frequency. Reviews are counted in the Recent activity
summary by `term_reviews.createdAt`.

Review candidate selection is per Term, not per Encounter. A Term appears at
most once during one review round, whether the user rates it or skips it. A
saved Review places that Term in review spacing based on its latest
`term_reviews.createdAt`. The Review page offers three queues: Waiting (terms
outside their spacing, including terms never reviewed), Never reviewed (terms
with no saved Review yet), and All terms (every reviewable Term, including
those still resting). All terms overrides the spacing for the round, but Terms
already seen in the current round remain excluded.

A Session-scoped review includes only Terms with an Encounter in that Session.
The latest Encounter inside the Session supplies the recognition that selects
the card, and the displayed Encounter also comes from that Session. The Review
setup dialog chooses the Session and the queue; a Session can be opened from its
detail page or picked directly on the Review page. Review spacing stays global:
Waiting respects it, Never reviewed narrows Waiting to Terms with no saved
Review, and All terms includes Terms still resting. Reviews saved from either
scope are ordinary Reviews.

## Review spacing

The review spacing is the global rest period after a saved Review, stored in
`users.reviewIntervalDays`. It defaults to 7 days and accepts 1–365 days,
offered as 7/14/21/30-day presets plus a custom value. The setting is global,
not per Term or per Review: changing it applies immediately to every Term,
recalculated from its latest `term_reviews.createdAt`. A Term inside its
spacing counts as in cooldown in Review health; a Term whose spacing has ended
is eligible.

## Daily review goal

The Daily review goal is the standing number of Reviews the user intends to
complete per WIB day (Asia/Jakarta), stored in `users.reviewDailyGoal` and editable from
the Review tab in Settings. It is a target, not a streak: the Review page compares today's
completed Reviews against it, and Review health projects what each pace would
do to the queue. The suggested goal tracks seven-day Term inflow with headroom
to drain the backlog and is clamped to 30–120; the user may set anything from
10 to 300.

## Settings

Settings is the dedicated `/settings` page reached from the account popover.
The bottom navigation stays at its five workspaces. A vertical section rail on
desktop and a 2×2 grid on mobile gather every preference that used to live in
the header:

- **Review** — the daily review goal and the global review spacing.
- **Notifications** — review-card enablement, timing, quiet hours, image and
  privacy options, device registration, pause, and test sends.
- **Appearance** — skin, light/dark register, pronunciation voice, device-local
  page zoom lock, and install.
- **General** — start page and Termux API keys.

The header keeps Help, Install, and the account popover (Settings and Log out).
Skin, voice, and page zoom lock choices stay device-local; review and start-page
preferences are stored on the user row.

## Review health

Review health is the descriptive statistics block on the Stats page. It reads
the live database and reports four things: the queue (reviewable Terms split
into never reviewed, in cooldown, and eligible by latest recognition), the pace
(reviews today, reviews per active day, and new-Term inflow), spacing (median
interval between two Reviews of the same Term, delay before the first Review,
and how many reviewed Terms were only reviewed once), and leakage (Reviews that
repeat the same Term on the same WIB day or within 45 minutes, plus the median
seconds between Reviews inside a sitting).

**Queue turnaround** is a model, not a measurement: at a steady rate of `R`
Reviews per day and a review spacing of `I` days, roughly `I × R` Terms are
resting, so the whole reviewable queue cycles in `reviewable / R - I` days.
**Backlog** clears
only while `R` exceeds the seven-day new-Term inflow, in
`neverReviewed / (R - inflowPerDay)` days; it is open-ended otherwise. The
current row uses the seven-day review rate so its per-day figure is comparable
with the seven-day inflow; the active-day average is reported separately.

## Recent activity

Recent activity is a descriptive reflection over a rolling 7-day, 30-day, or
12-month WIB window, a single WIB calendar year, or a custom inclusive WIB date
range of up to ten years. It is not a goal or streak. The current year and any
custom range that reaches into the future end today. It counts added Captures
by `uploadedAt`, curated Captures by `curatedAt`, new canonical Terms by
`createdAt`, natural Encounters by `createdAt`, and completed Reviews by
`createdAt`, with inactive days shown as zero. Each category is independent:
creating a new Term and linking it to a Capture records one Term event and
one Encounter event.
