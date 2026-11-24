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
square sticker label replaces a plain eyebrow.

Chosen direction: **strict neubrutalism.com** — the sticker album rebuilt as
stamped paper: off-white graph paper, 3px black outlines, hard zero-blur
shadows, square corners everywhere, square sticker labels pinned to card
edges, a flat yellow progress rail under the header, icon squares, and five
flat canonical accents with fixed jobs plus seven session-only card fills.
Content cards rest a fraction of a degree off true and straighten on hover.
Memorable moment: every piece of data wears its own colored sticker — status,
recognition, activity — so scanning colors beats reading labels.

Constraints: keep every existing behavior, route, label text, keyboard
shortcut, test assertion, and the PWA/offline story. Keep Pairing 2: Bebas
Neue display, Plus Jakarta Sans headings and controls, DM Sans body, JetBrains
Mono metadata. No image generation (code-led build). Dark theme stays
first-class. Color never carries meaning alone — stickers always show words
too.

Unresolved: none blocking. Wordkeep's mark stays a black tile with a yellow
bloom, with PNG icons regenerated from the shipped script.

## Direction contract

THESIS: Wordkeep's workspace as a physical sticker album stamped onto graph
paper: black outlines, hard shadows, square geometry, and every piece of data
wearing its own colored sticker — refusing the muted admin dashboard and the
gray tool look.

OWN-WORLD: Off-white graph-paper ground (#FFFDF5 light, #0A0A0A dark); 3px
black outlines on every surface, flipping to off-white in the negative-print
dark register; hard symmetric zero-blur shadows (3/5/8/12px, hover 7px);
square corners at every size; five flat canonical accents with fixed jobs —
yellow #FFD23F (primary action, active, activity), coral #FF6B6B (attention:
inbox, decode, selection, destructive), soft green #88D498 (positive: curated,
known, live), lavender #B8A9FA (knowledge: terms, meaning, review), sky
#74B9FF (media: captures, text) — plus seven session-only card fills (orange,
teal, rose, indigo, mint, peach, sand) that rotate with the five semantic
fills across Session cards and never carry a job; Bebas Neue poster display;
Plus Jakarta Sans headings and controls; DM Sans body; JetBrains Mono uppercase
micro-labels; a flat yellow progress rail as the header's bottom edge; square
Sticker labels pinned to card edges; icon chips in colored squares; content
cards tilted ±1.2° from `md` up and ±0.5° on phones, straightened on hover; a
sticker loader (mark on a yellow disc) for pending routes.

STORY: The owner lands and sees the archive as objects with status stickers.
Colors map to state everywhere — capture status (inbox coral, in progress
yellow, curated green, archived lavender), recognition (unknown coral →
familiar sky → uncertain yellow → known green), and activity series (captures
yellow, curation green, terms lavender, encounters sky, reviews coral) — while
every control keeps its incumbent behavior and words. Session cards are the one
decorative exception: their twelve fills rotate by position and may never be
read as status.

FIRST VIEWPORT (mobile): off-white graph-paper ground under the 64px header —
mark in a black tile, "Wordkeep" with a green section sticker, utility icon
chips (help, install, theme), coral logout power chip; flat yellow progress
rail; then the page statement: square sticker (category), black display
heading, quiet description, primary actions; then the data cards, each labeled
by a pinned sticker. Desktop: same language at 70px with the outlined center
nav; content on the 1500px grid.

FORM: pinned by the owner's **strict neubrutalism.com** direction, which
overrides the earlier vivid sticker-dashboard reference; square geometry,
3px outlines, and hard shadows win over rounded scrapbook treatments. seed:
92d920c0d9caa358.

FINISH: unreviewed and undocumented is unfinished; this build ends with the
finish review, the verdict, DESIGN.md, and every shipping raster carrying its
provenance.
