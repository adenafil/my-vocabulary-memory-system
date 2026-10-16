---
version: 1
slug: "apps-web-src-main-tsx"
primary_target: "apps/web/src/main.tsx"
related_targets: ["apps/web/src/app/router.tsx","apps/web/src/components/shell/app-shell.tsx"]
---

# Wordkeep web app — sticker rendition

Scope: the entire web surface — the authenticated app (Sessions, Inbox,
Terms, Term detail, Review, Stats, Capture detail, Moments) plus `/login` and
the public `/share` target — every route, dialog, empty/loading/error state,
light and dark theme, mobile and desktop.

Visitor mode: Operate. The returning owner with a phone in one hand: scan what
is waiting, act, leave; months of accumulated archive must stay scannable.

Audience, job, action: the single owner stashes captures now and curates
later. The surface is scanned to find what needs attention (Inbox counts,
Session totals, Review queue, Stats mirrors) and to act in one tap (upload,
curate, rate, open a capture). Success: nothing is ever lost and nothing
scolds.

Proof/content: real counts, statuses, sessions, terms and encounters from the
API; no invented data; product copy kept in its quiet voice except where a
sticker pill replaces a plain eyebrow.

Chosen direction: **pinned by the owner's reference screenshots** — a vivid
"sticker" rendition of the incumbent neobrutalist world: warm cream paper,
2px ink outlines, hard offset shadows, chunky rounded cards, capsule sticker
labels pinned to card edges, a rainbow edge strip under the header, icon
squares, and five saturated accents with fixed jobs. Memorable moment: every
piece of data wears its own colored sticker — status, recognition, activity —
so scanning colors beats reading labels.

Constraints: keep every existing behavior, route, label text, keyboard
shortcut, test assertion, and the PWA/offline story. No new typefaces. No
image generation (code-led build). Dark theme stays first-class. Color never
carries meaning alone — stickers always show words too.

Unresolved: none blocking. Wordkeep's mark may be recolored to the palette
(geometry unchanged), with PNG icons regenerated from the shipped script.

## Direction contract

THESIS: Wordkeep's workspace as a physical sticker album: cream paper, ink
outlines, hard shadows, and every piece of data wearing its own colored
sticker — refusing the muted admin dashboard and the gray tool look.

OWN-WORLD: Warm cream ground (#FBF4E4 light, #211C16 dark); 2px ink outlines
on every surface; hard offset shadows (2/4/6px, zero blur); rounded sticker
geometry (cards 16px, controls 12px, labels pill); five saturated accents
with fixed jobs — yellow #FFD43B (primary action, active, activity), pink
#FF7BAC (attention: inbox, decode, selection), lime #C3E84B (positive:
curated, known, live), purple #A98BFB (knowledge: terms, meaning, review),
cyan #6ED3F5 (media: captures, text) — plus deep red #D93A3F for destructive;
IBM Plex Mono uppercase micro-labels; Space Grotesk black display; a
pink→orange→yellow→lime→cyan→purple strip as the header's bottom edge;
capsule Sticker labels pinned to card edges; icon chips in colored squares;
a sticker loader (mark on a yellow disc) for pending routes.

STORY: The owner lands and sees the archive as objects with status stickers.
Colors map to state everywhere — capture status (inbox pink, in progress
yellow, curated lime, archived purple), recognition (unknown red → familiar
cyan → uncertain yellow → known lime), and activity series (captures yellow,
curation lime, terms purple, encounters cyan, reviews pink) — while every
control keeps its incumbent behavior and words.

FIRST VIEWPORT (mobile): cream ground under the 64px header — mark in a black
tile, "Wordkeep" with a lime section pill, utility icon chips (help, install,
theme), pink logout power chip; rainbow strip; then the page statement: pill
sticker (category), black display heading, quiet description, primary actions;
then the data cards, each labeled by a pinned sticker. Desktop: same language
at 70px with the outlined center nav; content on the 1500px grid.

FORM: pinned by the owner's reference screenshots (vivid sticker dashboard);
a pinned decision beats the roll, and the roll ran after the pin for the
record, per the finish review. seed: 92d920c0d9caa358.

FINISH: unreviewed and undocumented is unfinished; this build ends with the
finish review, the verdict, DESIGN.md, and every shipping raster carrying its
provenance.
