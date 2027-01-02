# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

One person: the single owner of the archive, an Indonesian-speaking adult who
meets English words and phrases while watching films and series, reading
articles, or scrolling conversations — usually on a phone, often mid-activity,
sometimes offline afterwards. Their job: stash the exact moment (a screenshot
or a passage of text) in seconds without breaking the flow, then return later,
at whatever energy they have, to curate one capture at a time. The owner
prefers searching meanings in sources they choose themselves and treats writing
those meanings down as part of the learning. There is exactly one user; no
teams, classrooms, or publics are in scope.

## Product Purpose

Wordkeep (*your personal language archive*) is a private, single-user
vocabulary memory system. It keeps the real moments where its owner met
English — screenshots or text passages, called Captures — lets them curate each
one deliberately (mark the term, record the meaning in that context, rate
recognition), links every appearance of the same Term into one chronological
timeline, and reflects the journey in quiet personal statistics. Product
creed: **save now, understand later, and remember through context.** Success
means moments are never lost, curation can always wait without guilt, and old
contexts stay findable.

## Positioning

Not a dictionary, not an automatic AI tutor. A bounded OCR backfill may
transcribe subtitle pixels into an empty Context, but nothing is interpreted for
the owner: they search their own sources and write their own understanding, and
the product holds the archive of real contexts plus the honest history of
recognition. The manual subtitle reader extracts a crop the owner selects, while
the scheduled backfill only fills an empty Context from the display image and
keeps weaker readings as suggestions. Neither path writes meanings,
translations, tags, terms, or recognition. A neighboring product could copy the
features but not the personal context archive or the deliberate, human-paced
ritual around it.
Deliberate Reviews stay separate from natural Encounters, and a skipped
rating is stored plainly as `unknown` rather than a separate unrated state.

## Operating Context

English is met mid-activity (film, series, article, conversation, game);
screenshots accumulate on the phone and are uploaded in bulk (one action
accepts up to 200 files; Android share sheet lands on `/share`). Curation
happens at other times, either inside a Capture Session (one source: an
episode, a chapter, a reading) or across everything in the Inbox. Reviews are
occasional deliberate check-ins, not a schedule. Statistics are read rarely, as
a mirror, not a scoreboard. The app is an installable PWA (standalone on
Android); it opens offline as a shell, while inbox and curation need internet.
Deployment: Cloudflare Pages frontend talking to a private Hono API on a VPS
through a Pages Function proxy.

## Capabilities and Constraints

- Capture Sessions group captures by source; the Inbox is the cross-session
  curation queue. Capture statuses: `inbox`, `in_progress`, `curated`,
  `archived`.
- Capture content can be replaced or cleared in place from capture detail and
  the sidebar Edit details sheet. Replacing uploads a new image or saves a new
  passage; clearing removes only the image or text and the Thread paragraphs
  while keeping the capture, its metadata, Session, dates, and linked
  encounters (anchored terms fall back to page level). A cleared capture shows
  **Content cleared** in tiles, feeds, session previews, and the sidebar, and
  offers to refill the same capture without leaving it. Raw YouTube moments are
  not editable this way, and merged captures must be split before replacing or
  clearing. Uploading an image already saved on another capture is rejected
  with a link to that capture. Permanent delete still requires its own
  confirmation and removes the capture and its linked encounters.
- Image captures offer a manual subtitle reader: crop the subtitle area, review
  and edit the extracted text, then place it in Context or include it in a
  copied AI prompt. It never runs during upload and never applies a reading
  without confirmation.
- The image **Copy AI prompt** picker can copy either a screenshot-reading
  prompt or a text-only prompt built from saved Context text (falling back to
  the stored OCR suggestion when Context is empty). The text-only variant never
  asks the AI to look at an image, and the picker skips section 2 vocabulary
  selection when the user lets the AI choose.
- Thread splits one PDF page capture or long text capture into editable ordered
  paragraphs (`p1`, `p2`, …) inside the capture. Terms can be anchored to a
  paragraph, grouped under it on the capture page, and use its text as context
  in capture detail, term timelines, Review, Quick Review, notifications,
  Session terms, search, and usage prompts. Deleting a paragraph with linked
  terms confirms first and keeps those encounters as page-level terms with
  capture-level fallback context. Per-paragraph **Copy AI prompt** uses only
  that paragraph's text and vocabulary suggestions. Each paragraph also carries
  its own manual **translation** (editable inline on the capture page,
  independent of the capture-level translation) and a **Read aloud** control
  that speaks the paragraph while highlighting the current word; paragraph
  translations are searchable.
- The **Session terms** list is built for reading. Image and moment rows show
  the resolved Context (anchored paragraph first, then capture Context) with a
  read-aloud control, and rows show the capture-level **Translation** in
  expandable Markdown when present. The reading position (the topmost visible
  row) is saved on the server per Session and sort, restored with a brief
  highlight on return — across devices and days — and ignored while searching;
  a missing saved encounter falls back to the top. The last sort chosen for a
  Session is also saved on the server and restored on return, with an explicit
  `?sort=` overriding it for that visit. Image previews open the zoom
  viewer on double-click/double-tap or from the **Enlarge image** button while a
  single click still opens capture detail. For a merged image capture the
  preview shows the frame the encounter came from with a `1 / N` badge, the
  viewer opens on that frame and browses the other frames with swipe, chevrons,
  or ←/→ at 100% zoom, and the capture link opens capture detail on that frame.
  Term detail uses the encounter's resolved frame for its hero image, and
  Review, Quick Review, Term detail, and search capture links carry the same
  frame selection.
- The capture action rail and each Thread paragraph offer **Paste AI result**
  to import vocabulary items and the section 1 translation from a copied AI
  answer. Opening the dialog reads the clipboard once and auto-fills the
  answer only when it recognizes the AI result format (a section 1 translation
  or section 2 items); plain text is ignored and manual paste still works when
  clipboard access is denied. The translation, meaning, and note Markdown
  editors open in Preview with Write one click away, and each item heading has
  a pronunciation button using the app's speech voice. The `###` items in section 2 become encounters and section 1
  Markdown (including its heading) becomes the capture- or paragraph-level
  translation in the same transaction; the owner can edit fields, exclude
  items or the translation, and see new, existing, or duplicate status before
  confirming, with a warning before replacing an existing translation. Fields
  map to canonical term, form shown, part of speech (normalized to the base
  options, with a warning when left unspecified), and meaning in this context;
  item-level notes become the encounter note while section 4 notes are ignored.
  Existing terms are reused by normalized form and part of speech, or the owner
  may pick another same-form candidate or create a new term; duplicates at the
  same capture frame and paragraph anchor are skipped. Imported encounters use
  recognition `unknown`. No AI service is called automatically.
- **Copy usage prompt** builds a CEFR-graded request for one Encounter's sense.
  An optional meaning breakdown adds Indonesian glosses for meaningful phrases
  and, when chosen, for content words only; phrasal verbs and idioms stay whole.
- **Copy AI prompt** on Session terms builds a client-side clipboard prompt from
  up to 30 selected terms in a Session or the active search results. The dialog
  loads all terms with checkboxes, a local search box, and **Select all shown**
  / **Clear** controls; scopes of 30 or fewer terms start fully selected and
  larger ones start empty, while changing scope keeps selected terms that still
  exist and drops missing ones. It offers an Essay (optional topic and length)
  or one sentence per term, CEFR levels A1–C2 (Mixed for sentences only), and
  optional Indonesian translations. Repeated Encounters merge into one Term
  with up to five contextual meanings; terms without a meaning stay listed and
  are marked unanchored. No AI service is called.
- A separate background backfill may read the display image of image captures
  whose Context is empty and fill it only when the reading is trustworthy:
  English, mean confidence at least 60, no weak words, 1–4 lines, at most 300
  characters, letters present, and not a bare sound cue such as `[MUSIC
  PLAYING]`. Weaker readings stay as suggestions in the capture and never
  overwrite Context. Context carries provenance (`manual` or `ocr`) and every
  capture has an OCR status, so autofilled text can be identified, edited into
  manual text, or rolled back. The backfill runs in bounded batches on the API
  host, never in the upload or curation request path, and never fills meanings,
  translations, tags, terms, or recognition.
- Video imports turn one film in a server drop folder into one image Frame per
  subtitle cue. The cue is burned into the frame and stored as Context with
  `subtitle` provenance. Extraction runs outside the request path, either on
  request or in the nightly batch, resumes after interruption, and deletes the
  source film only after a clean run. v1 is
  limited to SDR video up to 1080p, one film per import, and text subtitle
  tracks; image-based tracks need an uploaded SRT. Frames are ordinary
  captures, so they use the same Inbox, curation, review, export, and deletion
  paths as screenshots.
- A Term is a canonical form plus part of speech; Encounters link Terms to
  Captures; recognition values are `unknown`, `familiar`, `uncertain`,
  `known`. Every Encounter carries one, and a skipped rating is stored as
  `unknown`.
- Reviews are stored apart from encounters, cap one appearance per term per
  review round, and hold a global review spacing — 7 days by default,
  configurable from 1 to 365. The Review setup dialog offers Waiting, Never
  reviewed, and All terms queues; All terms overrides the spacing for the round.
  A Session can be reviewed from its detail page or picked on the Review page;
  the scope includes only Terms encountered there and combines with any queue.
- Settings is a dedicated page behind the account menu: Review (daily goal and
  spacing), Notifications (review cards), Appearance (skin, register, voice,
  page zoom lock, install), and General (start page, Termux API keys). The page
  zoom lock is device-local and best-effort: browser menu zoom, keyboard
  shortcuts, and accessibility zoom still work. The five bottom-nav workspaces
  stay unchanged.
- Statistics: learned (unknown → known), slipping, review health, and a quiet
  activity record over rolling 7/30/365-day windows, individual calendar
  years, or a custom multi-year range (captures, curation, terms, encounters,
  reviews) where inactive days are normal, zero-filled values.
- Search spans canonical forms, surface forms, meanings, notes, and capture
  context, and each hit resolves the encounter's frame on merged image captures
  so its capture link opens that frame. Export is a dated JSON archive; import
  does not exist yet.
- No signup, OAuth, automatic translation, automatic tagging or term
  extraction, AI processing, or public password reset; single owner; password
  recovery is an administrative CLI command. OCR is local Tesseract and never
  runs in the upload or curation request path.
- Stack is fixed: Bun workspace with a Vite + React + TypeScript PWA
  (Tailwind CSS v4, Radix-based shadcn/ui-style components, TanStack Query,
  React Router, sonner). Existing behavior, copy, tests, keyboard shortcuts
  (`/`, `?`, `Esc`), and the offline story must keep working.

## Brand Commitments

- Name: **Wordkeep** — "your personal language archive". The default identity is
  **Wordspark** — ten seeded, tapered petals around a center, with the north
  petal pulled slightly longer as a bookmark echo — shared by the app mark,
  favicons, manifests, and install icons. **Sakura** uses a dedicated five-petal
  blossom with a deep ink center; every other skin keeps Wordspark. Every asset
  comes from `apps/web/scripts/generate-icons.py`; the marks may be recolored
  with the theme but their geometry is generated, never hand-edited.
- The default skin is **Album**, and its install identity is the default PWA
  identity. Per-skin/per-register manifests and icons let a new install match
  the active skin, but an icon already on a home screen is owned by the OS and
  needs a reinstall or re-add to change; iOS always uses its static
  apple-touch icon.
- Voice: quiet, human, unhurried, a little wry ("Words arrive with baggage.",
  "Progress, not pressure.", "Meet an old friend."). No hype, no streaks, no
  gamified pressure; empty states are normal states.
- The interface is written in English while the owner's notes and meanings are
  often in Indonesian; mixed-language content is expected.
- The incumbent visual identity is a neobrutalist system (hard offset shadows,
  2px ink borders, cream-leaning paper, mono micro-labels). The owner pinned a
  vivid "sticker" rendition of it as the redesign reference (screenshots of a
  colorful outlined dashboard).

## Evidence on Hand

- `PRD.md` (product requirements, in Indonesian), `README.md` (operational and
  product notes), `CONTEXT.md` (domain glossary: Capture, Capture Session,
  Inbox, Term, Encounter, Review, Recent activity, Context provenance, OCR
  suggestion).
- No testimonials, customers, benchmarks, or press exist and none may be
  invented.

## Product Principles

1. **Save first.** Capturing must never be slower than the habit it replaces;
   fields are optional, bulk upload is the norm, and curation always waits.
2. **The owner's own context is the material.** Nothing is interpreted
   automatically: OCR may transcribe subtitle pixels into Context, but meanings,
   notes, terms, and recognition remain the owner's work and the archive's
   value.
3. **Quiet honesty.** No pressure mechanics; zero is shown as zero, a skipped
   rating is stored as `unknown`, history is never overwritten, and separation
   between natural encounters and deliberate reviews is preserved.
4. **Private by default.** Single owner, private media, exportable archive;
   nothing is public unless the owner acts.
5. **The interface is a calm workbench.** Familiar controls, obvious state,
   and scannable structure come before expression.

## Accessibility & Inclusion

Primary use is touch on a phone, one-handed; the installed PWA must stay
operable with one thumb and visible in outdoor light (high-contrast, saturated
surfaces). Desktop keeps full keyboard operation and visible focus; motion
respects `prefers-reduced-motion`; text selection, carets, and scrollbars stay
themed. Large, readable type for mixed-language notes (English UI, Indonesian
meanings).
