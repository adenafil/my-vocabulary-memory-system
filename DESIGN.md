---
name: Wordkeep
description: Your personal language archive in six skins — Sakura's Hanami-by-day, Yozakura-by-night journal, Claude's warm conversation desk with a sidebar shell, Terminal's dark-tech signal surface, the strict neubrutalist sticker album (default), the Broadsheet newspaper, and Cinema's private projection room — each in light and dark.
# The tokens below describe the Album skin. Claude's, Terminal's,
# Broadsheet's, Cinema's, and Sakura's palettes live in
# apps/web/src/features/theme/skins.ts and their CSS blocks in globals.css.
colors:
  # Surfaces (light)
  cream-paper: "#fffdf5"
  ivory-card: "#ffffff"
  secondary-fill: "#f2efe6"
  muted-fill: "#eae6da"
  muted-ink: "#4a4a4a"
  stage: "#000000"
  overlay: "#000000"
  # Outline, text, shadow
  ink: "#000000"
  hard-shadow: "#000000"
  # Primary accent + fixed-job siblings
  sticker-yellow: "#ffd23f"
  sticker-pink: "#ff6b6b"
  sticker-lime: "#88d498"
  sticker-purple: "#b8a9fa"
  sticker-cyan: "#74b9ff"
  # Session-only card fills — decorative, never semantic
  sticker-orange: "#ffa94d"
  sticker-teal: "#4ecdc4"
  sticker-rose: "#ff9ebb"
  sticker-indigo: "#8b9cf9"
  sticker-mint: "#a7f3d0"
  sticker-peach: "#ffc9a3"
  sticker-sand: "#e9d8b4"
  # Theme-invariant sticker constants
  sticker-ink: "#000000"
  sticker-ivory: "#fffdf5"
  # Semantic
  ring: "#000000"
  destructive: "#ff6b6b"
  destructive-ink: "#000000"
  # Dark register
  dark-paper: "#0a0a0a"
  dark-card: "#141414"
  dark-popover: "#1a1a1a"
  dark-secondary: "#1f1f1f"
  dark-muted-fill: "#1a1a1a"
  dark-muted-ink: "#b8b5ac"
  dark-foreground: "#fffdf5"
  dark-hairline: "#fffdf5"
  dark-ring: "#fffdf5"
  dark-destructive: "#ff6b6b"
  dark-stage: "#000000"
  dark-hard-shadow: "#fffdf5"
typography:
  display:
    fontFamily: "Bebas Neue, Oswald, Arial Narrow, sans-serif"
    fontSize: "clamp(2.5rem, 10vw, 3.75rem)"
    fontWeight: 400
    lineHeight: 0.9
    letterSpacing: "0.01em"
  headline:
    fontFamily: "Plus Jakarta Sans, Aptos, Segoe UI, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.035em"
  title:
    fontFamily: "Plus Jakarta Sans, Aptos, Segoe UI, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.025em"
  lede:
    fontFamily: "DM Sans, Aptos, Segoe UI, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.625
  body:
    fontFamily: "DM Sans, Aptos, Segoe UI, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.625
  label:
    fontFamily: "JetBrains Mono, Cascadia Mono, monospace"
    fontSize: "0.625rem"
    fontWeight: 600
    letterSpacing: "0.1em"
  button:
    fontFamily: "Plus Jakarta Sans, Aptos, Segoe UI, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 700
    letterSpacing: "-0.01em"
rounded:
  xs: "0"
  sm: "0"
  md: "0"
  lg: "0"
  nav: "0"
  full: "0"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "20px"
  "6": "24px"
  "9": "36px"
  "10": "40px"
  "16": "64px"
components:
  button-primary:
    backgroundColor: "{colors.sticker-yellow}"
    textColor: "{colors.sticker-ink}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    padding: "0 20px"
    height: "44px"
  button-secondary:
    backgroundColor: "{colors.ivory-card}"
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    padding: "0 20px"
    height: "44px"
  button-secondary-hover:
    backgroundColor: "{colors.secondary-fill}"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    padding: "0 20px"
    height: "44px"
  button-ghost-hover:
    backgroundColor: "{colors.secondary-fill}"
  button-destructive:
    backgroundColor: "{colors.destructive}"
    textColor: "{colors.destructive-ink}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    padding: "0 20px"
    height: "44px"
  button-pink:
    backgroundColor: "{colors.sticker-pink}"
    textColor: "{colors.sticker-ink}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    padding: "0 20px"
    height: "44px"
  button-small:
    rounded: "{rounded.sm}"
    padding: "0 12px"
    height: "36px"
  button-large:
    rounded: "{rounded.lg}"
    padding: "0 28px"
    height: "52px"
  sticker:
    backgroundColor: "{colors.sticker-yellow}"
    textColor: "{colors.sticker-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: "2px 10px"
  badge:
    backgroundColor: "{colors.sticker-yellow}"
    textColor: "{colors.sticker-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: "2px 10px"
  icon-chip:
    backgroundColor: "{colors.sticker-yellow}"
    rounded: "{rounded.md}"
    size: "40px"
  input-field:
    backgroundColor: "{colors.ivory-card}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "0 12px"
    height: "44px"
  card:
    backgroundColor: "{colors.ivory-card}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "20px"
  tone-card:
    backgroundColor: "{colors.sticker-lime}"
    textColor: "{colors.sticker-ink}"
    rounded: "{rounded.lg}"
    padding: "24px"
  session-tone-card:
    backgroundColor: "{colors.sticker-lime}"
    textColor: "{colors.sticker-ink}"
    rounded: "{rounded.lg}"
    padding: "24px"
    note: "Session cards rotate twelve decorative fills; the five semantic fills keep their fixed jobs."
  stat-card:
    backgroundColor: "{colors.ivory-card}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "28px 20px 20px"
  nav-bar:
    backgroundColor: "{colors.ivory-card}"
    textColor: "{colors.ink}"
    rounded: "{rounded.full}"
    padding: "4px"
    height: "44px"
  tabs-trigger-active:
    backgroundColor: "{colors.sticker-yellow}"
    textColor: "{colors.sticker-ink}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    padding: "0 16px"
    height: "44px"
---

# Design System: Wordkeep

## Overview

Wordkeep ships six skins over the same component tree, each in a light and a dark register: **Sakura**, **Claude**, **Terminal**, **Album** (the default), **Broadsheet**, and **Cinema**. Sakura is a living Japanese study journal — petal paper and rose ink by day, a plum-navy Yozakura night with dusty rose and lantern light, 1px rose hairlines, soft plum depth, Lora display, two swaying branches, drifting petals, a dedicated five-petal blossom, and paper lanterns after dark; its light register is Hanami and its dark register is Yozakura. Claude is a quiet conversation desk modelled on Claude.ai web and mobile — clean neutral paper (#fafafa) with a lifted #fcfcfb sidebar, white sheet cards, an ink action, a terracotta brand spark, Source Serif 4 statements and headings over Source Sans 3 UI and metadata, near-flat sheet shadows with hairline rules, and its own sidebar shell on desktop (288px, collapsible to 64px) with a drawer on mobile; its dark register is warm charcoal (#1f1e1d) with a #262624 sidebar, lifted sheets, and an ivory action. Terminal is a dark-tech signal surface — hairline grid, near-square corners, mono headings, lime actions, teal focus. Album is the strict neubrutalist sticker album documented in detail below; the front-matter tokens and the remaining sections describe Album unless they say otherwise. Broadsheet is a newspaper — white paper, a blackletter masthead, Newsreader headlines and prose, one hairline weight, no cards and no depth, news-blue links, and a stop-press red for edition marks. Cinema is a private projection room — a near-black ground with amber projector light and a fine grain, cream subtitle slates, condensed Bebas Neue display, and a velvet-red signal; its light register is a sun-faded matinee print. Claude, Cinema, and Sakura are the skins allowed a soft-depth register; each stays scoped behind its selector. Broadsheet joins Album and Terminal as a flat, rule-only skin.

**Creative North Star (Album): "The Sticker Album, Stamped"**

The Album workspace is a strict neubrutalist sticker album, not an admin dashboard. The ground is off-white graph paper, ruled every 28px in a faint black line; every surface sits on a 3px black outline and throws a hard, blur-free shadow straight down and to the right like a card pressed onto the page. Corners are square — the geometry is stamped, not cut — while content cards still rest a fraction of a degree off true and straighten on hover; forms, inputs, navigation, and the header stay square so the page remains easy to scan. Data is the collectible: each capture, term, session, and statistic wears its own flat canonical sticker — square labels pinned to card edges, icon chips on colored squares, counts on saturated tiles — so the archive reads as objects with status, not rows in a table.

The world is a vivid, flat sticker rendition of neubrutalism. Five semantic accents hold fixed jobs, and every accent always ships its word alongside the color: a coral "Inbox" sticker, a soft-green "Curated" sticker, a lavender "Meaning here" sticker. Session cards add seven session-only fills to that palette and rotate all twelve in card order, never borrowing a semantic job for decoration. The color is the fast channel; the mono micro-label is the truth. Nothing is ever scolded — empty states are dashed wells that say what they are, and quiet days are normal states.

Album's dark register is a negative print, not a different language: the paper turns near-black, the outlines and hard shadows flip to off-white, and the sticker fills stay their constant light values so colored data keeps the same reading in both themes. The flat yellow progress bar, the off-white rules, and the hard shadows all survive the theme switch; only the stage behind a screenshot stays black.

**Key Characteristics (Album):**
- Off-white paper ground (#fffdf5) ruled with a visible 28px black graph-paper grid in light; near-black #0a0a0a ground with an off-white grid in dark.
- 3px black outlines on every structural surface; hard zero-blur shadows with symmetric offsets (3px 3px / 5px 5px / 8px 8px / 12px 12px), and a 7px hover step.
- Square corners everywhere (`border-radius: 0`); content cards keep a slight hand-placed rest rotation — ±1.2° from `md` up and a ±0.5° micro-tilt on phones — and straighten on hover, while forms, inputs, headers, popovers, sheets, and dialogs stay square or within ±0.2°.
- Flat canonical accents with fixed jobs: yellow action, coral attention, soft green positive, lavender knowledge, sky media, plus coral as the reserved destructive signal.
- JetBrains Mono uppercase micro-labels (10–11px, 0.1–0.16em tracking) for all metadata; Bebas Neue 400 carries the page statement, wordmark, and big numerals, Plus Jakarta Sans 700 holds headings and controls, and DM Sans keeps body copy quiet.
- Square stickers pinned to card edges; icon chips in colored squares; a 3px flat yellow progress bar under the header that reveals from left to right as the page scrolls.
- Every route opens with one display statement; square sticker labels label objects and sections, never pages.

## Skins

A skin changes manner, not meaning. All six skins use the same component tree, routes, and semantic color jobs; they differ in surface, outline weight, corner radius, shadow, and display type.

- **Selection:** `data-skin="sakura" | "claude" | "terminal" | "album" | "broadsheet" | "cinema"` on `<html>` picks the skin; the `.dark` class picks the dark register. Album is the default; a saved skin is kept on existing devices, a retired skin maps to its closest living relative (Editorial → Broadsheet; Studio and Midnight → Claude), and Album is the fallback only when no valid skin is stored. **Settings → Appearance** offers a responsive skin grid, a light/dark segmented control, and a device-local page zoom lock (`wordkeep-lock-zoom`). The skin choice is stored per device in `localStorage` (`wordkeep-skin`, `wordkeep-mode`) and applied before first paint by an inline script in `index.html`. Claude's sidebar collapse is stored separately (`wordkeep-claude-sidebar.v1`) and never changes the skin.
- **Claude:** a quiet conversation desk modelled on Claude.ai on web and mobile. Clean neutral paper (#fafafa) with a lifted #fcfcfb sidebar and no grid; white sheet cards (#ffffff) at a 12px frame, 8px controls, and 1px neutral hairlines (#e7e7e4). Source Serif 4 Variable carries the wordmark, page statements, section headings, card titles, deks, quotes, and editorial markdown; Source Sans 3 Variable carries the UI, controls, and sentence-case metadata at 12–13px, with the sidebar's navigation and account row stepping up to 15px on the desktop rail and 16px in the drawer, 13px section labels, and 36–40px rows; JetBrains Mono survives only in code. Ink (#141413) is the action — primary buttons and filled states — while the terracotta spark (#d97757) is reserved for the brand mark, focus (#c96442), the mobile progress rail, and the activity heatmap; the quiet signal is #a94f2f. A pale surface wash (#f0f0ee) marks the active nav, tabs, and selected states. In the light register, sidebar labels, section labels, and icons hold full ink (#141413) and secondary detail copy settles at dark warm charcoal (#3d3d3a). Status tones are pale tints with darker `--mark-*` dots; session cards stay sheet-white with a small tone dot and an inline capture count, 18px serif titles, 12px sans metadata, and no poster furniture. Depth is near-flat — cards rest on their hairline with at most a 1px sheet shadow, and only floating chrome (popovers, dialogs, the drawer) earns the soft pop shadow. The shell is Claude's own: on desktop a fixed sidebar (288px, collapsible to a 64px icon rail with tooltip labels, persisted per device) carries the spark and a 20px serif wordmark, a borderless New session call to action, the Recents list (ten rows at a time with Show more, pinned sessions first, each session row led by a chat icon, each Inbox row led by an inbox icon, a right-edge chevron beside the 3-dot menu that expands a row to reveal an indented In progress (n) before Inbox (n) filtered session links — hidden when a queue is empty and collapsed by default, expansion kept while the rail collapses or the drawer remounts, and a matching `?status=` deep link auto-revealing and highlighting the active queue link while the parent session row keeps its active mark without a second `aria-current` — and a 3-dot menu that appears on hover, focus, or the active row to pin, rename, or delete), an Inbox queue of ten still-uncurated captures with Show more, where each row carries a 3-dot menu matching capture detail — status Inbox / In progress / Curated / Archived, Curate, Edit details, Details, Add term, Play moment for YouTube captures, Generate still frame for moments, and Delete with confirmation — so sheets and dialogs open over the current page and actions refresh captures, counts, sessions, and activity, a divider, the five workspace destinations, Search/Shortcuts/Install, and the account row (name, Ultra plan, chevron) in its footer whose popover carries a Theme selector for Light, Dark, and System, while the content shifts by the sidebar width and no top header renders (the sidebar's scroll container hides its native scrollbar while keeping wheel, touch, and keyboard scrolling); on phones a slim sticky bar (menu, spark + brand, 2px terracotta progress rail) opens the same content as an edge-to-edge drawer with a 26px serif wordmark, with the same hidden scrollbar on its scroll container, where a right swipe anywhere outside the guarded left edge, text fields, horizontal scrollers, and open dialogs pulls the drawer in under the finger and a left swipe pulls it out while the overlay fades, committing past the distance/flick threshold or springing back otherwise, and where the Recents and Inbox 3-dots stay visible and open bottom action sheets (the Inbox sheet scrolls its full action list above the drawer), Recents rows expand the same In progress → Inbox queue links, and the bottom tabs are replaced by the drawer everywhere except the full-height Moments feed, which keeps its docked bar. The capture detail still owns the whole viewport with no sidebar or offset. The dark register is warm charcoal: #1f1e1d paper, #262624 sidebar ground, #30302e sheet cards, #faf9f5 text, an ivory action, the spark lifting to #e08a68, and the active wash to #2f2e2c; its primary sidebar labels and icons hold the full #faf9f5 foreground while section labels, plan text, and counts stay muted, and text-bearing tone panels tint 18% into the card. Anchors clear only the slim mobile header (scroll padding collapses to 1rem at `lg`, where there is no header), and print hides the sidebar and mobile bar.
- **Terminal:** a dark-tech signal surface. Hairline 1px rules, 2–3px corner radii, no offset shadows, a 32px line grid, IBM Plex Mono headings/labels/buttons, Space Grotesk prose, lime primary, and a teal focus signal. Tone fills read as tinted paper in light; in dark they become dark signal panels with light text and a 3px tone bar on large panels. Hover lifts and press translations are suppressed. The header progress rail is a 2px lime fill on a hairline track. The activity heatmap uses the shared, clearly separated five-level signal ramp.
- **Album:** the strict neubrutalist sticker album documented here. Off-white graph paper (#fffdf5) ruled every 28px in a faint black line, 3px black outlines, symmetric zero-blur shadows (3/5/8/12px, hover 7px), square corners at every size, a ±1.2° hand-placed tilt on content cards from `md` up and a ±0.5° micro-tilt on phones (dialogs stay within ±0.2°), Bebas Neue display over Plus Jakarta Sans headings and controls, DM Sans body, JetBrains Mono metadata, a desktop nav whose hover and active slots become yellow ink-edged stickers, and constant sticker fills in both registers. Its dark register is a negative print — #0a0a0a ground, #141414 cards, off-white outlines, shadows, and text — and its header progress rail is a 3px flat yellow bar on a quiet track.
- **Broadsheet:** a daily paper modelled on NYT Web on desktop and the NYT News app on mobile, with a light Tempo Indonesia edition accent. The page frame is 1280px, reading copy is 600px (37.5rem), and the story rail is 17rem. White paper (#ffffff) with no grid; no cards — only pages, columns, rules, and type — with square frames and controls, black page rules, and 1px hairlines (#dfdfdf). UnifrakturMaguntia 400 sets the masthead only; Newsreader Variable carries page and story headlines, deks, reading copy, captions, long-form quotations, and statistic numerals; Libre Franklin keeps controls, navigation, bylines, and labels; IBM Plex Mono is reserved for the dateline, folio, and code. Action is black (#121212) with white ink; focus, body links, and small link labels use one news blue (#326891); Tempo's stop-press red (`--edition-red`) is reserved for edition marks, the lead kicker, the Tempo rule, and live marks, never ordinary links or section labels. The shell is a newspaper flag: a mono dateline row (full English date, `All the words fit to print`, `A1`, with `Edisi Malam` after dark), the nameplate with a small italic `The`, the section index on its own rule beneath it, a `Today's Paper` shortcut at the far right, and a double rule closing the header. Phones trade that flag for a 52px app bar with a compact nameplate, search, and account menu, plus a sticky section rail on section routes and a four-tab bar — Sessions, Inbox, Terms, Review — with Stats in the account menu. Search is an archive overlay over Sessions and Terms, opened from the masthead, the account menu, the footer, or `⌘/Ctrl+K`; the Sessions page keeps its own filter field. Sessions become a front page: an asymmetric A1 shape with a photo-led 8/12 lead story — a visible 3:2 YouTube still, caption, `Credit: YouTube` line, a red `Laporan Utama` kicker, serif dek, byline block, listen/share/save rail, and continue-reading cue — and the next two stories stacked as 4/12 briefs beside it with small floated stills, then hairline-ruled columns with floated secondary stills and a narrow right rail at 1280px. Below the fold, an `In brief` band sets the Word of the Day, the review desk, the latest lexicon entries, and the most-captured stories as ruled departments; the rail carries the edition summary, five most-captured stories, and a ruled Word of the Day drawn deterministically from the date, and the band repeats the word and list on narrow screens where the rail disappears. The front page hides the per-card capture tally in favour of the desk's own metadata row; card tools stay on hover or keyboard focus, and story bylines read `By The Sessions Desk · date · N min read`. A four-column colophon closes every page — Sections, The archive, The paper, Tools & about — with the colophon and a legal row beneath it. Articles open with a folio, a 600px headline measure, a source line, `Ikhtisar` at-a-glance facts, a `Baca juga` link, and a printed-edition line; at 1280px the listen/share/save tools and the More-in index move into a sticky right rail. Term articles add `The record`, a recognition trail, and a captioned hero; edit and merge fold into an overflow menu. In the installed app, a phone story keeps its tools inline until the byline scrolls away, then a floating story toolbar offers Save, Share, Listen, and More while replacing the bottom tabs; mobile web always keeps the four tabs. Installed-app readers can restore the tabs in Settings, and the More sheet carries Review this story, Print edition, Appearance, and a three-step reading scale stored on the device. The Listen action prints its spoken duration as `Listen · N min`. Reading copy uses #363636 on white and #d6d6d6 on the late edition. The dark register is a late edition: #121212 ground, #1a1a1a surfaces, #f2f2f2 text, the black primary becomes off-white, and the blue lifts to #9ab8d8. Broadsheet is flat: no shadow except where a dialog, popover, toast, or the phone story toolbar floats above the page. When printed, the app chrome and article controls drop away, the body is justified and hyphenated in newspaper columns, story cards and encounter entries avoid splitting mid-frame, a compact colophon closes the last page, and a print footer repeats the route's folio and URL.
- **Cinema:** a private projection room. The dark register is the signature: near-black #0d0907 ground, #17110d cards, #f4e6d1 cream text, a fine grain and an amber projector wash over the page, 1px brass hairlines (#3a2d22), 14px frames, and 10–12px controls. Bebas Neue carries display statements, page and card headings, session titles, the wordmark, and statistic numerals; Space Grotesk keeps prose and controls; IBM Plex Mono keeps metadata. Amber (#e9b366) is the working action and focus; velvet red (#d75b48) is the signal, underline, and attention mark, never the primary button. Session cards are reels: a 6px perforated tone strip, a Bebas reel index, and an inline capture count. Text captures are subtitle slates with an amber left rule; screenshot stages get a projector glow and a slide-like shadow. Dark tone labels are smoked-glass chips — 16% tone mixed into the card, tone text, and a tone hairline. The header rail is a 4px amber→red fill over a perforated track, and the activity heatmap is an amber ramp. The light register is a matinee print: aged cream #f2e7d5 ground, #fbf4e7 cards, #271c13 text, burnt-amber #9a511c action, and brick-red #a83a2d signal. Depth is warm and soft in both registers, never a hard offset.
- **Sakura:** a living Japanese study journal in two registers. The light register, Hanami, is petal paper (#fff7f5) with ivory cards (#fffcfa), 1px rose hairlines (#e8cbd1), 18px frames, 10px controls, and soft plum shadows; the ground carries a petal blush and matcha wash over a 24px washi dot grid. The dark register, Yozakura, is plum-navy (#1b1726) with #241e31 cards, #f4e8ec ivory text, dusty rose (#e3a3b5) action with deep plum ink, lantern amber (#e7b47c) signal, a moon halo, and no grid or grain. Lora Variable carries h1, the wordmark, session titles, statistic numerals, and the Sessions empty-state heading, with Japanese Mincho fallbacks; Space Grotesk keeps section headings, UI, and body; IBM Plex Mono keeps metadata. Rose is the action (#d98fa3 light with #40343b ink, #e3a3b5 dark with #2b1c24 ink), and focus is #b05a70 light / #e3a3b5 dark. Session cards are ivory sheets with a 3px tone edge, a mono index, and a faint five-petal blossom. A fixed, pointer-transparent atmosphere sits behind every app-shell route: a top-right branch and a mirrored lower-left branch draw themselves in and sway, blossoms pop open, petals drift on the wind, and paper lanterns glow after dark. The login page is a split leaf: its own arched scene, rose seal, and two lanterns frame the text page, while the reading-room photograph is printed as an arched, rose-hairline plate on the facing page; the standalone share and error states keep the base paper ground; the Sessions empty state grows its own sprig. Light tone fills are washi pastels with plum ink; dark tone labels are smoked-glass chips — 16% tone into the card, tone text, and a tone hairline. The progress rail is a 3px rose→matcha fill in light and rose→lantern in dark. Sakura uses a dedicated five-petal blossom, not Wordspark: notched petals around a deep ink center, shared with its favicon and install icons. Motion is deterministic CSS and collapses under `prefers-reduced-motion`.
- **Progress rail:** all skins read the same continuous scroll position (0% at the top, 100% at the bottom, every value between). The fill is clipped from the left, so 1% shows a sliver and 99% leaves a sliver of track. Normal pages track the document; Moments and Explore track their inner feed through `[data-scroll-root]`. The rail is the header's bottom edge, so it travels with the header when the header tucks away.
- **Tokens:** all skins are CSS custom properties in `apps/web/src/styles/globals.css`. Claude's conversation-desk geometry and sidebar shell are scoped to `[data-skin="claude"]`, Album's blocks to `[data-skin="album"]`, Terminal's structural overrides to `[data-skin="terminal"]`, Broadsheet's newspaper geometry to `[data-skin="broadsheet"]`, Cinema's projector geometry to `[data-skin="cinema"]`, and Sakura's journal geometry to `[data-skin="sakura"]`, so each skin keeps its own tokens while remapping the shared brutalist utilities. The progress rail uses `--progress-track` and `--progress-fill`; the dialog renders from the registry in `apps/web/src/features/theme/skins.ts`; adding a skin means adding a token block, one registry entry (including its preview metadata), and any skin-scoped structural overrides.
- **Install identity:** `apps/web/scripts/generate-icons.py` writes one manifest per skin and register (`/manifests/{skin}-{mode}.webmanifest`) plus matching 192/512, maskable, and apple-touch icons. The active skin and register swap the manifest link at runtime, so a new install captures the current identity. An icon already on a home screen belongs to the OS and cannot be changed by the page; Android may refresh it on an update, while iOS keeps the static apple-touch icon, so a different identity needs a reinstall or re-add. Sakura installs under a five-petal blossom; Claude installs under the Wordspark bloom in terracotta on ink; Broadsheet installs under a blackletter W outlined from UnifrakturMaguntia and embedded in the icon generator. The default manifest, favicon, apple-touch icon, and legacy PWA icons are Album light.

### Named Rules
**The Skin Owns Its Mannerisms Rule.** Outline weight, radius, shadow, display type, and any living atmosphere are skin decisions, not global constants. Claude's white sheet cards, tone dots, sidebar navigation, serif statements, and near-flat sheet depth apply inside Claude; Album's 3px ink outlines and constant stickers apply inside Album; Terminal's hairlines and register-mapped tone fills apply inside Terminal; Broadsheet's blackletter nameplate, column rules, serif display, news-blue links, and stop-press edition marks apply inside Broadsheet; Cinema's projector glow, grain, perforated reels, and subtitle slates apply inside Cinema; Sakura's petal-paper washes, rose hairlines, serif display, blossom watermark, swaying branches, drifting petals, and night lanterns apply inside Sakura. Semantic jobs (action, attention, positive, knowledge, media, destruction) stay stable across all six.

**The One Contract Rule.** A new skin must consume the existing tokens and component classes rather than fork pages. If a skin needs a structural exception, scope it under that skin's selector so the other skins are untouched.

**The Scoped Softness Rule.** Claude's near-flat sheet shadows and pop shadows are skin-local, not a loosening of Album or Terminal. Cinema's projector glow, grain, and warm plate shadows and Sakura's petal-paper and matcha washes, soft plum plates, and drifting petals are equally skin-local. Gradient and soft-depth rules that are forbidden in the other skins remain forbidden outside `[data-skin="claude"]`, `[data-skin="cinema"]`, and `[data-skin="sakura"]`. Broadsheet is flat like Album and Terminal; its only shadows are the scoped elevation of a dialog, popover, toast, or the floating phone story toolbar.

## Colors

The palette below is the Album skin. Claude maps the jobs to an ink action (#141413 light, #faf9f5 dark), a terracotta brand spark (#d97757 light, #e08a68 dark), focus #c96442 light / #e08a68 dark, and a pale surface-active wash (#f0f0ee light, #2f2e2c dark) on clean neutral paper (#fafafa light, #1f1e1d dark) with a lifted #fcfcfb light / #262624 dark sidebar, white sheet cards (#ffffff), graphite ink (#141413), full-ink sidebar labels and icons, and dark warm-charcoal (#3d3d3a) detail copy; its five semantic tones are pale warm tints with darker `--mark-*` values for the dots that carry them, and the seven session-only fills follow the same tint recipe, becoming smoked tints (18% into the card) in the dark register. Terminal reuses the same semantic jobs with its own values (lime primary, teal signal, green-tinted neutrals); Broadsheet collapses action to black and puts links, focus, and the heatmap on one news blue (#326891 light, #9ab8d8 dark), keeps its five semantic tones as pale newsprint washes on labels and adds the seven session-only washes, with darker `--mark-*` values (yellow #8a6a1f, pink #a44a3f, lime #4f6b3a, purple #5c5c92, cyan #3f6b73, plus matching marks for orange, teal, rose, indigo, mint, peach, and sand) for the small square that carries tone meaning; its light ground is #ffffff with #ffffff pages and #121212 ink, and its dark ground is #121212 with #1a1a1a surfaces and #f2f2f2 text. Cinema maps action and focus to projector amber (#e9b366 dark, #9a511c light), attention and signal to velvet red (#d75b48 dark, #a83a2d light), and keeps the five semantic tone jobs as smoked-glass chips in the dark register and muted film-label tints in the light register; the seven session-only fills use the same chip and tint recipes; its dark ground is #0d0907 with #17110d cards and #f4e6d1 cream text, and its light ground is #f2e7d5 with #fbf4e7 cards and #271c13 sepia ink. Sakura maps action to rose (#d98fa3 light with #40343b ink, #e3a3b5 dark with #2b1c24 ink), focus to #b05a70 light / #e3a3b5 dark, and attention and signal to matcha green (#64745d light) or lantern amber (#e7b47c dark), and keeps the five semantic tone jobs as washi pastels with plum ink in the light register and smoked-glass chips — 16% tone into the card, tone text, and a tone hairline — in the dark register, with the seven session-only fills matching; its light ground is #fff7f5 (Hanami) with #fffcfa cards and #40343b plum ink, and its dark ground is #1b1726 (Yozakura) with #241e31 cards and #f4e8ec ivory text. See Skins.

An off-white paper-and-black-ink base interrupted by five semantic flat stickers, seven session-only card fills, and a coral destructive signal — high contrast, high chroma, zero gray-tool neutrality.

### Primary
- **Sticker Yellow** (#ffd23f): the primary action and active-state accent. Fill of the default button, the active tab and nav slot, the activity heatmap's presence ramp, capture-position number chips, the sticker loader disc, the selection highlight wash, and the flat progress bar. It is the most frequent accent, so it is spent on "where you are" and "do this next."

### Secondary
- **Sticker Coral** (#ff6b6b): attention, selection, and destruction. Capture status `inbox`, the Inbox tab when active, selection washes, the decode/reveal surfaces, failed-state icon chips, the logout chip, and destructive confirm actions. Coral means "waiting for you" or "you touched this."
- **Sticker Soft Green** (#88d498): positive outcome. Capture status `curated`, recognition `known`, saved/confirmed check chips, the header's section pill, the "live" upload states, and the curated activity tile.
- **Destructive Coral** (#ff6b6b): destruction only. Delete buttons, destructive dialogs' confirm action, destructive-section rules, and error text. It is the same flat coral as the attention sticker, contained by black text and a black outline; never used for emphasis or brand.

### Tertiary
- **Sticker Lavender** (#b8a9fa): the knowledge register. Terms, canonical forms, "Meaning here" / "Meaning in this context" labels, review surfaces, term links' underline decoration, and the terms/meaning activity tiles.
- **Sticker Sky** (#74b9ff): the media and context register. Captures as objects, text-capture labels, translations, encounter counts, and the session source labels.

### Session Fills
Seven decorative fills exist only to give Session cards their album rhythm; they never carry a semantic job and never leave the Sessions page. All twelve rotate by card index.
- **Orange** (#ffa94d), **Teal** (#4ecdc4), **Rose** (#ff9ebb), **Indigo** (#8b9cf9), **Mint** (#a7f3d0), **Peach** (#ffc9a3), and **Sand** (#e9d8b4) join the five semantic fills. Each skin mutes, tints, or darkens them by register exactly as it treats the semantic fills; Album keeps them constant in both registers.

### Neutral
- **Cream Paper** (#fffdf5): the light theme's ground under everything, carrying the 28px black graph-paper grid.
- **White Card** (#ffffff): card, popover, input, and toast surfaces — the album's cards, a half-step brighter than the ground.
- **Ink** (#000000): foreground text, every 3px outline, and the light hard-shadow color; the system's single darkest value.
- **Secondary Fill** (#f2efe6): hover wash for ghost/secondary surfaces; **Muted Fill** (#eae6da): media wells, scrollbar tracks, skeleton bodies, and the heatmap's empty level; **Muted Ink** (#4a4a4a): all quiet description and metadata text.
- **Stage** (#000000): the dark media well behind screenshots on the capture page; **Overlay** (#000000 at 65%): dialog scrims.
- **Outline** (#000000 light, #fffdf5 dark): the structural border and focus token. Focus is a solid 3px outline held 3px off the control, never a translucent ring; selected capture cards keep a solid frame with a paper gap.
- **Dark register:** on `.dark`, the ground becomes near-black #0a0a0a, cards lift to #141414 (popovers one more step to #1a1a1a), text turns off-white #fffdf5, quiet text lightens to #b8b5ac, outlines and hard shadows flip to #fffdf5, fills become #1f1f1f / #1a1a1a, and the stage stays black. Sticker fills do not change.

### Named Rules
**The Fixed Jobs Rule.** Colors map to state, never decoration. Capture status, recognition rating, and activity series each have an exact, stable color; the mapping is read in both directions, so colors beat labels at scanning speed. New features adopt an existing job before inventing a new hue — and no new semantic hues are invented.

**The Session Palette Rule.** Session cards are the one sanctioned decorative surface. They rotate twelve fills in card order so the archive reads as a sticker album: the five semantic fills plus seven session-only fills (orange, teal, rose, indigo, mint, peach, sand). A session fill never appears on a status badge, recognition rating, chart series, or action; only the five semantic fills may leave the Sessions page. The capture-count badge and the card's words carry the meaning, so the rotation stays readable in grayscale.

**The Words-Never-Off Rule.** Color never carries meaning alone. Every colored surface shows its word (or icon plus word) — a sticker, a label, a count, a tile title — so the system survives grayscale and color-blindness. A color with no word is a bug.

**The Constant Sticker Rule (Album).** Within the Album skin, the twelve sticker fills (five semantic and seven session-only) plus `sticker-ink` and `sticker-ivory` are theme-invariant constants: in dark mode they keep their light values and their ink text. Only surfaces, neutrals, and the destructive register re-map. A muted dark-register sticker doesn't exist. Terminal, Claude, Broadsheet, Cinema, and Sakura deliberately break this rule: their tones are tinted by register (see Skins).

## Typography

**Display Font:** Bebas Neue, self-hosted (`@fontsource/bebas-neue`, 400), with Oswald / Arial Narrow / sans-serif fallbacks for Album's page statement, wordmark, and statistic numerals. Plus Jakarta Sans, self-hosted variable (`@fontsource-variable/plus-jakarta-sans`, 200–800), carries Album's headings, card titles, navigation, tabs, labels, and controls. Claude sets the wordmark, page statements, section headings, card titles, deks, and editorial markdown in Source Serif 4 Variable (`@fontsource-variable/source-serif-4`), keeps Source Sans 3 Variable (`@fontsource-variable/source-sans-3`) on the UI, controls, and statistic numerals, and reserves JetBrains Mono for code; Terminal uses IBM Plex Mono for headings and buttons; Broadsheet sets the masthead in UnifrakturMaguntia 400 (`@fontsource/unifrakturmaguntia`) and uses Newsreader Variable for display statements, page and story headings, session titles, deks, reading copy, captions, quotations, and statistic numerals; Cinema also uses Bebas Neue for the same display roles while keeping Space Grotesk on controls and prose; Sakura uses Lora Variable for display statements, session titles, the wordmark, statistic numerals, and the Sessions empty-state heading, with Japanese Mincho fallbacks, while Space Grotesk keeps section headings, prose, and controls.
**Body Font:** DM Sans, self-hosted variable (`@fontsource-variable/dm-sans`, 100–1000), with Aptos / Segoe UI / sans-serif fallbacks for Album's prose, descriptions, inputs, and card copy. Broadsheet sets reading copy, deks, captions, and blockquotes in Newsreader Variable and keeps Libre Franklin Variable (`@fontsource-variable/libre-franklin`) for controls, navigation, bylines, and labels. Claude keeps Source Sans 3 for UI prose, controls, and metadata, and sets markdown/editorial copy in Source Serif 4; Terminal, Cinema, and Sakura keep Space Grotesk.
**Label/Mono Font:** JetBrains Mono, self-hosted variable (`@fontsource-variable/jetbrains-mono`, 100–800), with Cascadia Mono / monospace fallbacks for Album's metadata, stickers, badges, counts, and keyboard hints and Claude's code. Broadsheet keeps IBM Plex Mono only for the dateline, folio, and code, and sets metadata in Libre Franklin. Terminal, Cinema, and Sakura keep IBM Plex Mono.

**Character:** Album runs Pairing 2: Bebas Neue is the poster line — condensed, loud, and reserved for the opening statement, wordmark, and big numerals — while Plus Jakarta Sans 700 keeps headings, navigation, tabs, and controls structural; DM Sans 400 keeps paragraphs calm and scannable, and JetBrains Mono reads as printed tape. Display sizes stay near-solid (0.84–0.95 line-height) and carry a slight positive tracking so the condensed caps do not collide; quiet descriptions relax to 1.625 leading at 14/16px. The contrast between the condensed display and the quiet body is the typographic trick. Broadsheet sets a blackletter nameplate over Newsreader headlines, deks, and reading copy, with Libre Franklin bylines and controls and Plex Mono only the dateline and code; Cinema uses Bebas Neue's condensed poster caps at 400 with a 0.9 line-height on page statements and a 0.95 line-height on session titles; Claude pairs Source Serif 4 at 500 for the wordmark, page statements, section headings, and card titles with 400 for editorial markdown, deks, and quotes, while Source Sans 3 at 500 carries controls and 400 carries UI prose and metadata, with JetBrains Mono confined to code; Sakura swaps display statements, session titles, the wordmark, statistic numerals, and the Sessions empty-state heading to Lora's warm, brush-cut serif while keeping Space Grotesk for section headings, prose, and controls and Plex Mono for metadata.

*Recorded drift: the shipped Space Grotesk webfont registers itself as "Space Grotesk Variable" while the other skins' stacks request "Space Grotesk", so their fallback chain can paint instead of the self-hosted face. Album avoids the mismatch by requesting the registered Bebas Neue, Plus Jakarta Sans Variable, DM Sans Variable, and JetBrains Mono Variable families; the global Space Grotesk drift is left unrepaired.*

### Hierarchy
- **Display** (400, `clamp(2.5rem, 10vw, 3.75rem)` → md `clamp(3rem, 7vw, 6rem)`, 0.92→0.9): the single statement that opens each route ("Words arrive with baggage.", "Progress, not pressure."). Sessions page runs larger (`clamp(3rem, 8vw, 7rem)`, 0.84); term detail `clamp(2.5rem, 9vw, 5rem)`; capture statement `clamp(2rem, 4vw, 3.6rem)`. One per route. Set in Bebas Neue at 400 with 0.01em tracking; Bebas is a single-weight condensed face, so the weight is the face itself rather than a synthetic bold.
- **Headline** (700, 1.5rem): section and card headings inside the page ("Recent activity", "Encounters", "Review health"), usually tracking −0.035em, often preceded by an icon or a sticker. Set in Plus Jakarta Sans.
- **Title** (700, 1.25–1.5rem): dialog titles, "Curation details", encounter term names inside cards. Set in Plus Jakarta Sans.
- **Lede** (400, 1rem, 1.625): the quiet description under a display statement, capped at 58ch; 14px on small screens. Set in DM Sans.
- **Body** (400, 0.875rem, 1.625): all card prose, hints, and descriptions; muted-ink unless the surface is a colored sticker. Set in DM Sans.
- **Label** (600, 0.625rem, 0.1em tracking, uppercase, mono): every micro-label — stickers, badges, dates, counts, session metadata, file statuses. Section-level mono labels step to 11px with 0.16em tracking ("764 recorded events in the last 12 months"). Set in JetBrains Mono.
- **Button** (700, 0.875rem, −0.01em): control text; small buttons keep the same size, large steps to 1rem. Set in Plus Jakarta Sans.

### Named Rules
**The Mono Is Tape Rule.** The skin's mono — JetBrains Mono in Album, IBM Plex Mono everywhere else — is reserved for metadata that acts like a printed label: statuses, dates, counts, source lines, keyboard hints. Prose, headings, and controls never run mono. If a line reads like a sentence, it is not a label.

**The Statement Opens The Page Rule.** Each route opens directly with its display statement — no eyebrow, kicker, or category label above it. Category labels exist as square stickers pinned to card edges and inside section headers, where they label objects. A label floating above a page heading is a defect, not a pattern. Broadsheet is the one exception: its section name and date sit above the title as a ruled newspaper folio, not as a marketing eyebrow, and the folio is part of the page furniture rather than a label on the statement.

## Layout

The shell is a direction-aware sticky header with a scroll-progress underrule and a floating bottom bar on mobile; content sits in centered grids on off-white paper. The capture detail is the exception: it drops the shell chrome entirely and owns the viewport.

- **Shell:** header 64px mobile / 70px from `md`, sticky, paper ground, with the scroll-progress rail (2px terracotta in Claude (on its slim mobile header; the desktop sidebar carries no rail); 3px flat yellow in Album; 2px lime in Terminal; 2px black in Broadsheet; 4px amber→red over perforated track in Cinema; 3px rose→matcha in Sakura's Hanami register and rose→lantern in Yozakura) as its bottom edge. Broadsheet's flag is 52px on phones, where the nameplate shrinks to an app bar and a separate section rail takes the second row on section pages; it becomes a centred nameplate over its own index at 148px from tablet, and 158px from 1024px. Claude renders no top header on desktop: a fixed sidebar carries the spark and brand, a New session action, the Recents list (10 + Show more, per-row pin/rename/delete, titles aligned with the heading and Inbox rows, and a right-edge expand chevron revealing an indented In progress (n) → Inbox (n) filtered session links, with expansion persisting across rail collapse and drawer remounts and matching `?status=` routes auto-expanding and marking the active queue link), an Inbox queue (10 + Show more, per-row capture actions matching capture detail: status, Curate, Edit, Details, Add term, Play moment for YouTube, still frame for moments, and Delete), the five workspace destinations, a Search/Shortcuts/Install group, and the account row, while the content shifts by the sidebar width (288px expanded, 64px collapsed, persisted per device); the sidebar's single scroll container (shared by the desktop rail and mobile drawer) hides its native scrollbar via `scrollbar-width: none` and `::-webkit-scrollbar { display: none }` while keeping `overflow-y-auto` scrolling; on phones a slim sticky bar with only a menu button, the brand, and the 2px terracotta rail opens the same sidebar content as an edge-to-edge modal drawer (a right swipe anywhere outside the guarded left edge, text fields, horizontal scrollers, and open dialogs pulls it in under the finger, and a left swipe pulls it out while the overlay fades, committing past the same distance/flick threshold or springing back otherwise), replacing the bottom tabs everywhere except the Moments feed, which keeps its docked bar. The rail tracks the active scroll container continuously from 0% to 100%. Scrolling down past 64px slides the header fully away with a 240ms transform; any upward scroll brings it back, and it is always present within 16px of the top. The motion is a translate, never a fade, and it respects `prefers-reduced-motion`. The header stays put on the full-height Moments feed, where it occupies its own flex slot rather than overlaying the feed. Utilities on the right: the archive search (and `⌘/Ctrl+K`), help, install, the account popover (Settings, Search, Shortcuts, and Log out), and, in Broadsheet, a `Today's Paper` shortcut. On phone-sized Broadsheet the header keeps only search and the account menu, and hides help/install inside the account popover.
- **Bottom nav (mobile):** a fixed bar inset 12px from the edges above the safe area — 5 equal slots, icon over a 9px caption, active slot yellow with an ink border. It shares the header's direction-aware state: scrolling down slides it fully below the viewport edge with the same 240ms transform, and any upward scroll restores it. Moments runs a different shell: header hidden below `md`, full-height scroll-snap feed, nav docked as a relative bar at the bottom and therefore never translated. The capture detail renders neither header nor bottom nav, so its stage starts at the safe-area edge.
- **Content grid:** `max-w-[1500px]`, `px-4 py-8` mobile → `md:px-8 md:py-16`; Broadsheet frames the same routes at 1280px. Reading-width exceptions: moments 1240px, term detail 1100px (1280px in Broadsheet), review 900px, share page 3xl (768px), login card 384px.
- **Page statement:** display heading → description capped at 58ch → actions, closed by a 3px ink rule (`border-b-2 pb-8 md:pb-9`). Actions stack full-width on mobile and sit right/end from `sm`.
- **Card grids:** captures 1 col → 2 at `min-[480px]` → 3 at `lg` → 4 at `xl`; sessions 1 → 2 at `md` → 3 at `xl`; stat cards 1 → 2 at `sm` → 4 at `xl`; activity totals 1 → 2 → 3 → 5. Gaps run 16–24px.
- **Rhythm:** sections separate on `mt-10` (40px) or `pt-9` (36px) with 3px ink rules; cards pad 20px, tone cards 24px.
- **Scroll offsets:** `scroll-padding-top` 74px mobile / 80px `md`; `scroll-padding-bottom` 128px + safe-area on mobile so anchored items clear the header and bottom nav; content under the shell gets 120px + safe-area bottom padding on mobile. The capture detail is exempt from both: its main measures `100dvh` minus the safe-area top, and its save bar sits 16px above the safe area. Toasts anchor top-center below 768px at a 76px offset (clearing the header), bottom-right above it.
- **Session review:** the Session detail page puts a primary **Review Session** action beside its upload controls; it opens `/review?session=<id>` at the standard 900px review width. Below the progress stickers, the Review page carries a setup bar — a yellow icon chip, the current queue · Session · recognition summary, and a mono "Change" label — that opens a centered **Review setup** dialog. The dialog holds three queue radio cards (Waiting, Never reviewed, All terms), a Session combobox defaulting to All sessions, and the recognition toggle group. Apply starts a new round only when the Session changes; the other choices keep the current round so seen cards do not repeat. When scoped, a row above the statement keeps a sky "Session review" sticker and a linked Session name, and the global waiting and never-reviewed stickers stay hidden, keeping today/goal and Review health. Empty states speak about the Session and return to it; the never queue has its own "no never-reviewed terms" state with shortcuts back to Waiting or All terms.
- **Settings page:** `/settings` uses the standard page statement and a settings rail — a vertical section index on desktop and a 2×2 grid on mobile (Review, Notifications, Appearance, General). The Review section carries the daily goal and global spacing as stacked outlined cards; Notifications holds the review-card panels; Appearance stacks skin grid, register, pronunciation voice, page zoom lock, and install; General stacks start page and Termux API keys. Settings is reached from the account popover, never from the bottom nav.
- **Mobile-first chrome:** the capture page floats a save bar 16px above the safe area only while its details have unsaved changes; confirmation dialogs stay centered with `w-[min(620px, calc(100% - 2rem))]`; every add/edit data-entry form — Curation details, Add term, Edit encounter, Upload encounters, Add text, Import, Edit term, Merge term, and Edit/New Session — uses a full-screen sheet below `sm` and a right-side sheet above it, with a pinned heading and footer, a scrolling body, and focus returning to its trigger on close. The default sheet is 560px, term and video flows widen to 720px, and split text capture widens to 760px. On mobile the Settings sections form a 2×2 grid and its cards stack in one column; the breakpoint picks are Tailwind's `sm` 640 / `md` 768 / `lg` 1024 / `xl` 1280, plus two custom steps (`min-[360px]` to reveal the wordmark, `min-[480px]` for the second capture column).
- **Import sources:** Inbox and Session expose one **Import** action. Its sheet offers Server file, YouTube URL, From this device, SRT only, and PDF. Video sources queue frames; SRT only queues text Captures without a film; PDF renders selected pages in the browser into image Captures with selectable text, and the PDF itself is never stored. The device flow — local film, on-device frame extraction, progress, resume —, the SRT flow, and the PDF flow run inside the same sheet. The source picker appears only before an import starts, and closing during a device import asks for confirmation before stopping it; an active PDF import keeps the sheet open until it stops.

## Elevation & Depth

In Album and Terminal, depth is physical and printed, never atmospheric: hard offset shadows with zero blur, all in the structural ink color, so surfaces look stacked or glued rather than lit. Album offsets its shadows straight down and to the right (3px 3px, 5px 5px, 8px 8px, 12px 12px), so the stack reads as a stamped object; the hover step is 7px 7px. There is no ambient shadow vocabulary there — a shadow exists to state the object's rank (control → card → floating chrome → modal) and to respond to the pointer. In the dark register the shadow flips to off-white so the same stack reads as a negative print. The one soft shadow in those skins is a 6px-blur drop under photographs floating on the dark stage, where a hard edge would fight the image. Claude, Cinema, and Sakura are the sanctioned exceptions: Claude replaces the hard stack with a near-flat sheet shadow (cards rest on their hairline) and reserves a soft pop shadow for floating chrome, so sheet cards feel laid on the desk; Cinema replaces it with warm plate shadows under projector light, keeping the hard offset for nothing; Sakura replaces it with soft plum plate shadows and a faint glow on the loader, so paper surfaces feel laid on washi rather than stacked. Broadsheet is flat like Album and Terminal, and lifts only the things that actually float above the page.

### Shadow Vocabulary
- **Hard small** (`box-shadow: 3px 3px 0 var(--hard-shadow)`): stickers, icon chips, small controls, badges, nav chips, queue position chips.
- **Hard** (`box-shadow: 5px 5px 0 var(--hard-shadow)`): cards, sections, media wells, capture tiles, stat cards at rest.
- **Hard large** (`8px 8px 0 var(--hard-shadow)`): the hover lift of 5px surfaces, the bottom nav bar, the login card, text-capture figures.
- **Hard XL** (`12px 12px 0 var(--hard-shadow)`): dialogs and full-screen state cards only.
- **Hard hover** (`7px 7px 0 var(--hard-shadow)`): the default primary button's hover step.
- **Photo separation** (`0 1px 6px rgb(0 0 0 / 0.25)`): the single exception in Album and Terminal — photographs on the stage/ink wells only.
- **Claude sheet & pop** (`0 1px 2px rgb(20 20 19 / 0.03)` small, `0 1px 2px rgb(20 20 19 / 0.04)` card, `0 1px 2px rgb(20 20 19 / 0.05), 0 20px 50px -28px rgb(20 20 19 / 0.3)` floating, `0 24px 64px -24px rgb(20 20 19 / 0.4)` dialog/drawer): Claude's quiet replacement for the hard stack. The dark register raises the black opacity so the same soft rank survives on the charcoal ground.
- **Broadsheet rules:** no shadow on the page at all. The only elevation is the soft cast under a dialog, popover, or toast, which must read as floating above the paper rather than printed into it.

### Named Rules
**The Zero-Blur Rule.** In Album, Terminal, and Broadsheet, hard shadows have no blur radius and no opacity games in light theme. A soft, diffuse, or multi-layer shadow means the element has left the album; the only sanctioned blur is the 6px photo separation on the dark stage. Broadsheet carries no page shadow at all, only the cast under floating UI. Claude, Cinema, and Sakura are exempt by design: their soft shadows belong to their own manners and stay scoped to `[data-skin="claude"]`, `[data-skin="cinema"]`, and `[data-skin="sakura"]`.

**The Lift-Then-Press Rule.** Interactive surfaces move physically: hover lifts the element −2px on both axes and steps the shadow up (5px→8px on content cards; 5px→7px or 3px→5px on controls); pressing translates +3px and drops the shadow entirely, as if pressed into the paper. Claude, Terminal, Broadsheet, Cinema, and Sakura suppress the translation and answer with color and shadow instead. All of it collapses under `prefers-reduced-motion`.

## Shapes

The form language is stamped paper: square corners everywhere, 3px ink outlines on cards, buttons, inputs, stickers, chips, nav chips, dialogs, and even the progress rail's edges. Dashed 3px ink borders mark provisional wells: empty states, drop zones, and quiet notices sit on `bg-muted/40` with a dashed outline and a centered icon chip. Claude keeps the cut-paper grammar but quiets it: 12px sheet cards, 8px controls, 5px heatmap cells, pill labels, sidebar navigation with a soft-accent active wash, and 1px neutral hairlines; its wells are solid hairline panels on a faint neutral wash. Broadsheet keeps square frames and controls but removes card surfaces altogether: sections sit directly on the page, closed by one hairline or a double rule, with tone reduced to a small square mark or a coloured label wash.

Ruled seams, not boxes, separate things: page statements and sections close with 3px ink `border-b`/`border-t` rules, lists divide on 2px ink (`divide-y-2`), and capture tiles sit on a 3px ink top rule with a square hover field beneath. Term timelines hang off a 3px ink vertical rule with numbered yellow chips as markers. Selection is drawn as a whole-card frame (a solid 3px outline in the structural color held 3px off the card) plus a 20% coral wash across the media and a 10% wash on the caption field; while a selection exists, unselected cards dim to 60% and return to full opacity on focus. A restored position keeps the yellow 25% wash. Focus is a solid 3px outline at a 3px offset on controls, never a translucent ring. The dark stage and ink wells frame photographs in white-on-black chrome at 35–70% white strokes and text.

## Components

### Buttons
- **Shape:** square (0 radius) with a 3px ink border on every variant; small 36px, default 44px, large 52px; icon 44px square.
- **Primary:** sticker yellow fill, ink text, hard 5px shadow; the only yellow control — reserved for the page's one next action.
- **Hover / Focus:** lift −2px with the shadow stepping to 7px; press +3px with the shadow dropped; focus is a solid 3px outline held 3px off the control; disabled drops to 45% opacity with no motion.
- **Secondary:** white card fill on the ink border with a 3px shadow, lifting on hover (the workhorse "Browse / Cancel / Show" button). **Ghost:** transparent with a hover wash to secondary-fill and an ink border appearing only on hover — the quiet action (Skip, Retry, Open). **Destructive:** coral fill with black text, used only for delete/confirm. **Tone buttons:** coral (logout, filters), soft green, sky, ivory — used where the action *is* the state (recognition filters, decode/exposure actions on the review page).

### Chips (Stickers)
- **Style:** square, 3px ink border, 3px hard shadow, mono 10px bold uppercase with 0.1em tracking, 2px/10px padding; each tone fills with its constant sticker color and ink text. The `Sticker` component takes any semantic tone; the seven session-only fills stay on Session cards. The `Badge` is the same square label without the shadow.
- **Usage:** pinned to card edges (`absolute -top-3.5`) to name the object — capture status, session capture count, stat card label, login card ("Private archive"), error cards. Inline inside cards to label content blocks (sky "Text capture", lavender "Meaning here", yellow "Capture note"). Status stickers swap to a coral "Selected" sticker with a check when a capture is picked.
- **Icon stickers:** colored 40px (32/56 variants) squares, 0 radius, 3px ink border, 3px shadow, holding one icon — every card, empty state, upload drop zone, and queue row leads with one.

### Cards / Containers
- **Corner Style:** square (`rounded-2xl` remapped to 0).
- **Background:** white card on the paper ground for neutral containers; full sticker tones for session cards (twelve fills rotate by index — yellow → coral → soft green → sky → lavender → orange → teal → rose → indigo → mint → peach → sand — while the capture-count sticker rotates through the five semantic tones), stat cards, and activity tiles, always with ink text.
- **Shadow Strategy:** hard 5px at rest (see Elevation & Depth); dialogs step to 12px.
- **Border:** 3px ink on every card; rejected/empty wells use 3px dashed ink on a muted wash.
- **Moment cover:** a timestamp-only Moment shows the video's own YouTube thumbnail, hotlinked from `i.ytimg.com` and never stored, with the cue start on a rounded chip that borrows YouTube's duration timer. Generate still frame replaces it with the saved still. If the thumbnail fails, the ink panel, Moment sticker, and chip remain.
- **Session cover ghost:** a Session whose source link is a YouTube video prints that video's still behind the card content as a low-opacity, grayscale ghost — multiply on light surfaces and Album's dark register, screen on the dark paper skins. The title, meta, capture count, controls, and footer stay fully opaque; the still is a marker, never a replacement cover. It is hotlinked from `i.ytimg.com` and disappears cleanly when the thumbnail fails.
- **Internal Padding:** 20px standard, 24px tone cards, 28px top on stat cards to clear the pinned sticker.
- **Signature pattern:** the pinned sticker — a square label absolutely positioned at −14px over the card's top edge, left or right — names every stat card, session card, login card, and error card.
- **Session pin:** a 36px ivory icon button sits beside the edit control in the card's top-right cluster. The pin fills when active, and the leading stack icon becomes a filled pushpin, so a pinned Session is recognizable without opening it. Pinning changes order only, never the card's timestamp. The Sessions page search field sits under the page description, and the Session picker labels its pinned-first list “Pinned & recent.”
- **Broadsheet front page:** in Broadsheet, Session cards stop being cards. The page opens with a dated folio above the blackletter nameplate, then a front page in the shape of an A1: the first Session runs as a photo-led lead story across 8 of 12 columns — a visible 3:2 YouTube still with caption and `Credit: YouTube` line, a red `Laporan Utama` kicker, a 2.25–3rem Newsreader headline, a serif dek, `By The Sessions Desk · date · N min read`, a listen/share/save rail, and a continue-reading cue — while the next two stories stack beside it as 4/12 briefs with a headline, kicker, byline, and a small floated still. The rest set in hairline-ruled columns, two at 768px and three from 1024px, with a floated still where the source has one. The section kicker replaces the old `No. 02` index; the capture tally leaves the reading line, pin/edit controls settle into a quiet metadata row that appears on hover or keyboard focus, and tone is reduced to a small mark or label wash. A final row of one runs the full measure and a final row of two splits it, so the column rules never end in a stray third. At 1280px a narrow right rail carries the edition date, counts, five most-captured stories set in large grey serif numerals, a ruled Word of the Day, and section links. The folio system runs Sessions A1, session articles A2, Inbox A3, Terms B1, term articles B2, Review B3, term review history B4, and Stats C1. Each section page opens with its own kicker, date, and page folio, closes with a "More in…" index, and the colophon footer repeats the section index and folio. Article pages add a byline block, a source line, `Ikhtisar`, a Listen/share/save rail, and a printed-edition line; the front page's section name becomes a small standing head so the lead story owns the display size. On phones, the lead photograph runs edge to edge and a `Laporan Utama` story keeps Save, Share, Listen, and More in a floating toolbar once the byline scrolls away in the installed app; mobile web keeps the bottom tabs. Activity tiles follow the same grammar: ruled columns with a small square tone mark and a serif numeral.

### Inputs / Fields
- **Style:** 44px high, square, 3px ink border, white input fill, 12px horizontal padding; textarea lifts to 112px minimum with relaxed leading; selects reuse the trigger and open a popover card (square, 3px ink, hard 5px shadow) with 44px rows and a check indicator. Claude quiets the field to a 1px edge but keeps a dedicated `--input-border` (#8f8f8b light, #807d75 dark) instead of the decorative `--border` hairline, so the control boundary still clears 3:1 against the paper and card it sits on.
- **Focus:** a solid 3px outline in the structural ink, held 3px off the control; no border color change and no translucent ring.
- **Error / Disabled:** errors are text-only, 14px semibold in the destructive coral under the field; disabled drops to 50% opacity.
- **Labels:** 12px bold uppercase with 0.1em tracking; fields that need explanation use a help label with a dotted underline and a popover.

### Navigation
- **Header:** ink tile with the active skin's mark (Wordspark for every skin except Sakura, which uses its notched five-petal blossom with a deep ink center; 40px, square, 3px skin outline, skin depth) → "Wordkeep" in black with a pinned yellow section sticker (mono 9px, tracking 0.12em, dot + current section name) → utility icon chips (Help, Install) → the account popover with Settings and Log out. The scroll-progress rail closes the header.
- **Desktop navigation:** five 36px links sitting directly in the header; rest is quiet ink on paper, and every item carries a transparent 3px border so nothing shifts on hover. In Album, hover and the current route both become a yellow sticker chip — ink text, 3px ink border, square corners, `3px 3px` hard shadow — and pressing translates the chip 3px into the page and drops the shadow; reduced motion makes that instant. The other skins keep their own active treatments (soft-accent wash for the active route in Claude's sidebar and Sakura, underlined index tabs in Broadsheet, and so on). Broadsheet runs its index from the left edge of the ruled row beneath the nameplate and places `Today's Paper` at the far right of the utility row; both are hidden below `md`, where a sticky horizontal section rail under the 52px app bar carries the five destinations on section pages and a four-slot bottom bar carries Sessions, Inbox, Terms, and Review everywhere else, with Stats in the account menu.
- **Mobile nav:** the floating bottom bar described in Layout; active slot yellow with a 3px ink border; icons fill when active.
- **Route-level chrome:** the capture page's media stage is ink-dark with white ghost buttons. Its mobile chrome is action-only: the Hide control sits in the top bar beside the screenshot navigation and tucks the whole stage away — screenshot, navigation, and prompt actions — leaving a slim dark bar with Back and the Show toggle. The route renders no shell header or bottom nav, so the stage begins at the safe-area edge and, from `lg`, fills the viewport height; Back also stays in the collapsed bar because the global chrome is gone. After Previous/Next, swipe, arrow-key, or viewer navigation moves off the capture the detail page was opened on, an Exit button (LogOut icon) joins Back in both the desktop header and the collapsed mobile bar; it returns to the originating Inbox or Session list with the active status, sort, seed, and search preserved, while Back keeps stepping through capture history. The queue-step marker lives on the history entry so Exit follows browser Back/Forward and survives reload, disappears again once Back reaches the entry capture, and never appears for Moments or direct links; the collapsed mobile bar wraps the Back/Exit group and Show toggle so narrow screens never overflow. Leaving via Exit with unsaved edits still shows the leave confirmation. The capture date lives outside the stage as a quiet mono line under the page heading, and the stage carries no save status; while editing, the floating save bar is the only save metadata. Mobile also drops the "tap to enlarge" caption and the share hint, so the image owns the vertical space. On the image stage, a one-finger horizontal drag slides the active image (or PDF page) with the finger, resisting at the first and last target and snapping to the next or previous frame or capture past the distance or flick threshold; shorter drags spring back, vertical drags stay with the scroll, the frame thumbnail strip keeps its own horizontal swipe, and a drag suppresses the release click while a tap still enlarges. Text, PDF text, and video media keep the threshold swipe without drag feedback, and the motion collapses under `prefers-reduced-motion`. The toggle moves focus to its counterpart when the stage collapses or returns, so keyboard users are never dropped onto the document; desktop keeps the stage visible and retains the share hint. The page keeps scroll anchoring enabled now that the collapse is user-triggered, and the shell chrome tracker is disabled on this route because there is no header or bottom bar to hide. The save bar is a floating paper bar (3px ink border, hard shadow, mono status text, yellow save button) that appears only while the capture details are dirty: 16px above the safe area on phones, docked to the bottom of the detail column from `md`, and never reserving space for the action rail. The detail column keeps the full width it would have if the rail did not exist; the rail floats over an edge instead of shortening it. Every capture action lives in a floating rail docked to the right edge and centered vertically by default, built from the bottom-nav pill: a 22px-radius card on a 2px ink border and an 8px hard shadow, with a grip handle and icon-and-label tiles that scroll inside the rail on short viewports. Dragging the grip (or the compact tab) follows the pointer and snaps to the nearest left or right edge at the same vertical fraction; the side and position persist per device in localStorage and clamp to the viewport on resize or rotation, while the handle also moves the dock with arrow, Home, and End keys. A drag suppresses the release click so it never unfolds the actions. The rail carries the status menu, Mark curated, Edit, Details, Add term, and, for moments, a still-frame tile that reports Queued, Rendering, or Retry; Delete sits below a divider and asks for confirmation. At every width the rail folds to a single compact Actions tab and unfolds the same tiles in place — no sheet and no layout reflow. Phones start folded; the panel flips above the tab near the bottom edge and caps its height to the room available so it scrolls rather than clipping. Desktop starts expanded the first time, remembers the expanded or folded choice per device, and folds in place to the same Actions tab; toggling preserves the rail’s vertical centre, the tab still drags, and an outside press folds the desktop rail without a backdrop so the press still reaches the page. Tapping the tab again, pressing outside, pressing Escape, or using the desktop header’s collapse button folds it back. Escape returns focus to the Actions tab on phones and when the desktop rail owned focus, expanding moves focus to the collapse button, and an open select or dialog keeps its own Escape first and holds the rail open while it owns the pointer. The fullscreen image viewer browses the active capture list: edge chevrons and a position counter appear when another image exists, ←/→ and horizontal swipes move at 100% zoom (arrows pan while zoomed), merged-capture frames advance before the next capture, image-less frames and non-image captures are skipped, and crossing the end of a loaded page fetches the next page. Navigation follows the underlying capture route while the viewer stays open, starts each image at 100% with no pan offset, and hides the controls when the capture is the only image; when the capture form is dirty, the viewer closes first so the existing unsaved-changes confirmation shows on top of the page. Show details opens a read-only Capture details sheet — 560px on desktop, full-screen on mobile — that renders the full, unclamped Markdown for Status, Session, Context, Translation, Source, Link, and Note; it never edits, and closing returns focus to the tile that opened it. The page body keeps only the linked terms. Threaded captures show paragraph cards with their anchored terms; each paragraph card stacks its full-width paragraph text above a wrapping action toolbar, so the paragraph spans the full card width at every desktop width even while the read-aloud controls expand, and offers a Read aloud control (shared speech queue, yellow word highlight) and an Add/Edit translation action that opens an inline Markdown editor and renders the saved translation in a Sky block; the page-level terms card appears only once an encounter is unanchored (including after deleting its paragraph), and page-level terms are added from the rail’s Add term rather than a second button in the card. Edit/Add details opens Curation details in a right-side sheet on desktop (560px, pinned heading and footer, only the fields scroll) and a full-screen sheet on mobile; Session moves into that sheet and applies immediately, closing keeps the draft, and focus returns to its trigger. Linked terms render as encounter cards: term identity, form shown, and actions in a header, then a lavender “Meaning here” block. Cards span the detail column so their edges line up with the section rules, while the meaning keeps a readable measure instead of stretching across a wide desktop. Long meanings collapse to four lines on phones and seven from `sm`, with a fade and a Show full meaning control; an expanded card keeps Show less at the top of the block, and collapsed content is inert so hidden links cannot take focus. From capture detail, `Ctrl/Cmd + C` marks the capture curated (saving the draft and surfacing validation in Curation details when invalid), `Ctrl/Cmd + E` opens Curation details, `Ctrl/Cmd + A` opens Link a term, and `Ctrl/Cmd + D` opens the delete confirmation. Once open, `Ctrl/Cmd + E` closes Curation details, `Ctrl/Cmd + S` saves it through the same validation and mutation path as Save changes, `Ctrl/Cmd + A` closes Link a term, and `Ctrl/Cmd + D` cancels the delete confirmation; closing keeps the draft and returns focus to the trigger. The Edit details keys work even while focus is inside its fields, while Link a term leaves a non-empty editable field to native Select All and closes on `A` when focus is outside one or the auto-focused search field is empty. Nested menus, dialogs, and listboxes own the keyboard first; unrelated overlays (read-only details, vocabulary picker, thread editor, viewer, OCR, shortcut help, and archive search) keep capture shortcuts quiet, and `Ctrl/Cmd + C` leaves a selected passage to native Copy. Shortcut help lists the base and toggle keys on this route, including `Ctrl/Cmd + S`.
- **Capture media switch:** when a capture has a playable YouTube moment, the stage's bottom toolbar carries a two-option segmented control — **Image** | **Video** for screenshots, **Text** | **Video** for text captures — with the active option on a sliding ivory plate. The switch appears only when there is primary media to return to; a video-only capture opens straight to the player. Image/Text is the first-run view, and image captures remember the last chosen view on the device; text captures always open reading-first. The video view replaces the media in place with the dark stage player: the capture frame is the poster, the first play is a deliberate tap, and the context copy stays in Curation details instead of repeating under the player. After that first tap the same player survives next/previous — a cue from the same video is a seek, and a cue from another video swaps through the player API instead of rebuilding the iframe — so Loop and speed also carry across cues. The saved frame stays over the player until the new cue reports playback, with a small "Loading cue" badge instead of the old full-stage loading copy. The image actions stay in the toolbar in both views, and the standalone "Hear this moment." section is gone. Arrow keys move between the two options without navigating captures; OCR pauses an active player instead of unmounting it, and choosing Image again or hiding the mobile stage stops playback.

### Dialogs, Toasts, and States
- **Dialogs:** centered card, square corners, 3px ink border, hard 12px shadow, 24px padding, scrim of overlay at 65%; close chip is a 36px white square (square, 3px ink, 3px hard shadow). The Appearance and Review card setup dialogs remain thin wrappers around the same panels used in Settings, keeping the pinned-header pattern: heading and close chip stay fixed while only the settings body scrolls. Confirm flows pair a white cancel with a coral action.
- **Form sheets:** every add/edit data-entry flow uses the right-side sheet grammar instead of a centered dialog — full-screen below `sm`, a pinned right-side panel above it, a pinned header and footer, and one scrolling body. The close chip is labelled for its context (for example “Close details”), and closing returns focus to the trigger. Confirmation `AlertDialog`s, the OCR crop dialog (it needs a wide image canvas), and Shortcut help stay centered dialogs because they are not add/edit forms.
- **Vocabulary picker:** Copy AI prompt opens the shared section 2 picker as a form sheet. Below the Words or phrases field, focusing or tapping the combobox opens an inline suggestion panel inside the scrolling sheet body — no floating popover or clipping height — that shows top source words for an empty query and matches words plus contiguous source phrases while typing; prefix matches rank first, then frequency and source order, selected chips are excluded, and a bounded list ends with a dashed no-match hint that still accepts free text. Desktop auto-focus lands on the combobox, touch opens the panel on tap, Arrow Up/Down move the active option through `aria-activedescendant`, Enter adds the active suggestion or typed draft, Escape closes the suggestions before the sheet, and clicking an option adds a chip while keeping focus in the field. Selected words and phrases highlight every matching whole-word or contiguous-phrase occurrence in the Source text with a sticker-yellow mark, updating live as chips are added or removed, including restored selections. The 20-item cap and comma, paste, Backspace, and IME behavior stay intact. Selections live in capture-page state per capture and per Thread paragraph for the page session, so closing with the close button, Escape, a successful copy, or Skip and reopening the same picker restores the chips, queue navigation returns to them, and reload clears them.
- **Toasts:** top-center on mobile (76px offset under the header), bottom-right on desktop; white card, 3px ink, square corners, hard 5px shadow, bold title, muted description.
- **Alerts & banners:** destructive notices are a square box with a 3px coral border and a 10% coral wash; the offline banner is a full-width yellow mono strip under the header.
- **Loading:** skeletons are pulsing muted-fill blocks; route-level suspense shows the signature **StickerLoader** — the active skin's mark on a bobbing yellow disc with a coral "Loading…" sticker. Empty states are dashed wells with a tone icon chip, a black heading, and a quiet sentence; Sakura's Sessions empty state adds a growing sprig and a few drifting petals.
- **Activity heatmap:** 4px cells hairline-ringed at 40% outline on an empty muted fill. Five shared CSS tokens drive both the cells and the "Less → More" legend. In most light registers, the ramp runs from muted to a blend of 55% primary and 45% foreground, preventing low activity from disappearing into the empty fill; Album is the exception, running from muted to its flat sticker yellow in both registers so no olive enters the palette. In dark registers, it runs from muted to primary. Each step must remain visibly distinct from the previous one. Cells have 24px minimum targets on coarse pointers and themed focus outlines. Recognition history renders as a trail of status stickers joined by mono arrows.

## Do's and Don'ts

### Do:
- **Do** ground Claude on clean neutral paper (#fafafa) with a lifted #fcfcfb sidebar and no grid (warm charcoal #1f1e1d paper with a #262624 sidebar after dark), Album on off-white graph paper (#fffdf5) with a 28px black line grid (or near-black #0a0a0a with an off-white grid in its negative-print register), Terminal on its green-tinted paper with a 32px line grid, Broadsheet on newspaper white (#ffffff) with no grid, Cinema on near-black #0d0907 with an amber projector wash and fine grain (or aged cream #f2e7d5 in its matinee register), and Sakura on petal paper #fff7f5 with a petal blush and matcha wash over a 24px washi dot grid (or plum-navy #1b1726 with a soft moon halo and no grid in its Yozakura register); give every route the standard padding rhythm (`px-4 py-8` → `md:px-8 md:py-16`, 1500px max, 1280px in Broadsheet).
- **Do** give Claude 1px neutral hairlines, 12px white sheet cards, 8px controls, sidebar navigation with a soft-accent active wash, and near-flat sheet shadows (pop shadows only where UI floats), Album 3px ink outlines, symmetric hard zero-blur shadows, square corners, and a gentle hand-placed tilt from `md` up with a ±0.5° micro-tilt on phones, Terminal 1px hairlines and flat surfaces, Broadsheet 1px hairlines, black section rules, square frames, no card surfaces, and a blackletter nameplate, Cinema 1px brass hairlines, 14px frames, warm plate shadows, and a perforated tone strip on session reels, and Sakura 1px rose hairlines, 18px frames, soft plum plate shadows, and a 3px rose→matcha or rose→lantern tone edge on session sheets.
- **Do** keep Album's tilt to content cards (±1.2° at rest from `md` up, ±0.5° on phones, straightening on hover) and dialogs (±0.2° at most); leave forms, inputs, the header, popovers, and sheets square, and keep the phone micro-tilt gentle so columns stay scannable.
- **Do** keep the semantic jobs (action/active, attention/selection, positive, knowledge, media) and pair every one with its word; the hue values differ by skin but the jobs never do. Broadsheet is allowed to collapse action to black, put links, focus, and the heatmap on one news blue, and keep its semantic tones as pale newsprint washes; Broadsheet's tone meaning rides a small square mark or a label, never a full card fill. Claude keeps ink for action and spends one terracotta spark on brand, focus, progress, and the heatmap. The seven session-only fills never leave Session cards.
- **Do** keep all twelve sticker fills constant across themes with ink text on top inside Album — its dark theme changes surfaces and neutrals, never the stickers.
- **Do** open each route with exactly one display statement, a ≤58ch quiet description, actions, and a closing rule in the skin's line weight.
- **Do** label metadata in the skin's metadata face — JetBrains Mono in Album, Source Sans 3 at 12px sentence case in Claude, IBM Plex Mono in Terminal, Cinema, and Sakura, and Libre Franklin in Broadsheet — at 10px/0.1em (11px/0.16em for section counters), and PIN object labels as square stickers to card edges at −14px — except Broadsheet, Claude, Cinema, and Sakura, whose session capture counts sit inline; Broadsheet's tone also reduces to a small square mark or a coloured label wash, Cinema's moves to a perforated reel strip, Claude's reduces to a small tone dot, and Sakura's moves to a rose-hairline sheet with a blossom watermark.
- **Do** keep Claude's scroll-progress rail as a 2px terracotta line on the slim mobile header (the desktop sidebar carries no rail), Album's as a 3px flat yellow bar, Terminal's as a 2px lime line, Broadsheet's as a 2px black line, Cinema's as a 4px amber→red fill over a perforated track, and Sakura's as a 3px rose→matcha (light) or rose→lantern (dark) fill with a soft rose glow.
- **Do** give every Claude sidebar Inbox row the same 3-dot action menu as capture detail — a hover/focus/active dropdown on the desktop rail and a bottom action sheet in the mobile drawer — with actions running over the current page and refreshing the sidebar's queries; Play moment only appears for YouTube captures and still-frame actions only for moments.
- **Do** let Claude sidebar Recents rows expand with a chevron to show In progress (n) first and Inbox (n) second as filtered session links, hiding zero-count groups and omitting the chevron when a session has neither queue; keep expansion in the shell so it survives sidebar collapse and drawer remounts, auto-expand and mark the matching queue on a `?status=` deep link while leaving the parent session marked active without duplicate `aria-current`, and invalidate sessions after capture status or membership changes so the counts stay current.
- **Do** move interactive surfaces with the lift-then-press grammar and honor `prefers-reduced-motion` (Album; Claude, Terminal, Broadsheet, Cinema, and Sakura suppress the translations).
- **Do** keep all six skins on the same semantic color jobs and component structure — switch skins through **Settings → Appearance**, never by forking a page.
- **Do** keep Claude's sheet shadows, tone-dot cards, and sidebar shell under `[data-skin="claude"]`, Broadsheet's dateline, front-page grid, and rule-only surfaces under `[data-skin="broadsheet"]`, Cinema's projector glow, grain, reel strips, and subtitle slates under `[data-skin="cinema"]`, and Sakura's petal-paper washes, rose hairlines, serif display, blossom watermark, and drifting petals under `[data-skin="sakura"]`, so Album and Terminal never inherit another skin's manners.

### Don't:
- **Don't** place an eyebrow, kicker, or category sticker above a page heading — stickers label objects (card edges, sections), the display heading opens the page.
- **Don't** add new accent hues or reassign an existing one's job; coral is reserved for destruction only, and sky/lavender never mean "warning" or "error". The seven session-only fills are the sole decorative exception and may not be promoted to a semantic surface.
- **Don't** soften Album or Terminal with blurred/ambient shadows, glassy translucency, or gradients — Album and Terminal are flat-fill skins. Claude's sheet shadows and tone-dot cards, Cinema's projector glow, grain, and warm plate shadows, and Sakura's petal-paper washes, soft plum plates, and drifting petals are the scoped exceptions. Broadsheet is flat too; only its dialogs, popovers, and toasts carry a cast shadow.
- **Don't** mute, tint, or re-map sticker fills in dark mode within Album; a washed-out sticker is a failed sticker. Claude's, Terminal's, Broadsheet's, Cinema's, and Sakura's register-tinted tones are the sanctioned exceptions.
- **Don't** run body text in mono, or stack more than one display-size statement on a screen; cards cap at headline scale (1.5rem) with 4xl only for statistic numerals.
- **Don't** let a colored surface stand without its word, and never color-code recognition or status without the label riding along.
