# Domain context

This glossary defines the product language used in the API and interface.

## Capture

A Capture is a private screenshot and its optional curation metadata. A Capture
can belong to one Capture Session or remain ungrouped.

## Capture Session

A Capture Session, labeled **Session** in the interface, groups Captures from
one activity or source, such as an episode, chapter, article, game, or
conversation. It is distinct from an authentication session. The database and
TypeScript code use `capture_sessions` and `CaptureSession` to keep that
distinction explicit.

A Session's source metadata is optional. A Capture inherits any source field
that doesn't have a Capture-specific value. Detaching a Capture materializes
its effective source metadata before removing the association.

## Inbox

The Inbox is a cross-Session workflow view of Captures by curation status. It
doesn't own or group Captures.

## Term

A Term is the canonical form of a word or phrase plus its part of speech. The
same spelling with a different part of speech is a separate Term, so `light`
as a noun and `light` as an adjective have independent timelines. An
unspecified part of speech is its own variant. Deleting its last Capture or
Encounter doesn't delete the Term.

## Encounter

An Encounter records one Term found in one Capture. Deleting the Capture
cascade-deletes its Encounters.

## Review

A Review is a deliberate check-in on a Term, stored in `term_reviews` apart
from natural Encounters. Reviews never rewrite encounter history and never
feed Learned/Slipping classification, recognition sequences, encounter totals,
or term encounter frequency. Reviews are counted in the Recent activity
summary by `term_reviews.createdAt`.

Review candidate selection is per Term, not per Encounter. A Term appears at
most once during one open Review page session, whether the user rates it or
skips it. A saved Review places that Term in a 72-hour cooldown based on its
latest `term_reviews.createdAt`. The cooldown can be explicitly overridden, but
Terms already seen in the current session remain excluded.

## Recent activity

Recent activity is a descriptive reflection over the last 7, 30, or 365 UTC
calendar days, not a goal or streak. It counts added Captures by
`uploadedAt`, curated Captures by `curatedAt`, new canonical Terms by
`createdAt`, natural Encounters by `createdAt`, and completed Reviews by
`createdAt`, with inactive days shown as zero. Each category is independent:
creating a new Term and linking it to a Capture records one Term event and
one Encounter event.
