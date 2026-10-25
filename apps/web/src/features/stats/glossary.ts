/**
 * Plain-language definitions for every number on the stats page. The hints are
 * intentionally short: one idea per hint, no formulas, no jargon left
 * unexplained. Keep the titles short enough to sit above a two-sentence body.
 */
export const GLOSSARY = {
  capture: {
    title: "Capture",
    body: "A raw word, phrase, or sentence you save from something you read. A capture is not queued for review until you curate it into a term.",
  },
  curated: {
    title: "Curated",
    body: "A capture you turned into a term card with a canonical form, meaning, and context. Curating is what opens the door to reviews.",
  },
  newTerm: {
    title: "New term",
    body: "A term added to your archive for the first time in the selected range. It counts once, even if you review it many times.",
  },
  encounter: {
    title: "Encounter",
    body: "A logged meeting with a word in the wild — a fresh sentence or situation for a term you already keep. Encounters add context; reviews build memory.",
  },
  review: {
    title: "Review",
    body: "One saved rating of a term: unknown, familiar, uncertain, or known. Reviews are the only events that move a term up or down the ladder.",
  },
  ratingLadder: {
    title: "Rating ladder",
    body: "Unknown → Familiar → Uncertain → Known. Every move on this page compares one saved rating with the previous rating of the same term.",
  },
  heatmap: {
    title: "Activity heatmap",
    body: "Each square is one day. Brighter squares hold more recorded events. The colour measures volume, not how well you remembered.",
  },
  activeDay: {
    title: "Active day",
    body: "A day with at least one saved review. Captures alone do not make a day active.",
  },
  session: {
    title: "Session",
    body: "A run of reviews with no break longer than 45 minutes. Sessions show how often you sit down, not how long you study.",
  },
  averageActiveDay: {
    title: "Average active day",
    body: "Reviews in the last 30 days divided by the days you reviewed at least once. It shows how much you get through per study day.",
  },
  inflow: {
    title: "New terms inflow",
    body: "How many new terms entered your archive per day, averaged over the last 7 and 30 days. Compare it with your review pace to see whether the queue can shrink.",
  },
  streak: {
    title: "Streak",
    body: "Consecutive days with at least one saved review. Missing a day resets the current streak; the best streak stays on record.",
  },
  netMovement: {
    title: "Net movement",
    body: "Up moves minus down moves. A positive number means more terms climbed the ladder than slipped. It is not the number of known terms.",
  },
  reachedKnown: {
    title: "Reached known",
    body: "Reviews that lifted a term to Known in the period. The small number beside it counts terms that slipped out of Known in the same period.",
  },
  transitionMatrix: {
    title: "Transition matrix",
    body: "Each cell counts one move from a previous rating (row) to the next rating (column) for the same term. The diagonal means the rating did not change. Green cells climbed; red cells slipped.",
  },
  lastEightWeeks: {
    title: "Last 8 weeks",
    body: "Rating moves grouped by the week of the later review. Each bar stacks up (green), flat (grey), and down (red). Bar height uses a square-root scale, so quieter weeks remain visible.",
  },
  learned: {
    title: "Learned",
    body: "A term whose first-ever rating was Unknown and whose latest rating is Known. The middle steps do not matter.",
  },
  slipping: {
    title: "Slipping",
    body: "A term that reached Known at some point, but whose latest rating is no longer Known.",
  },
  cooldown: {
    title: "72-hour cooldown",
    body: "After a saved review, the same term rests for 72 hours before it can appear again. The rest protects memory from same-day repetition.",
  },
  readyNow: {
    title: "Ready now",
    body: "Terms you can review right now: never reviewed, plus terms whose 72-hour cooldown has ended.",
  },
  neverReviewed: {
    title: "Never reviewed",
    body: "Terms in your archive with no saved rating yet. They become reviewable as soon as they are curated.",
  },
  overdue: {
    title: "Overdue",
    body: "Terms whose cooldown has already ended and are still waiting. Overdue means waiting longer than planned, not forgotten.",
  },
  eligible: {
    title: "Eligible",
    body: "Reviewable terms outside the 72-hour cooldown — the ones the review screen can serve right now.",
  },
  reviewable: {
    title: "Reviewable",
    body: "Every curated term that can enter the queue: eligible now, plus those still in cooldown. It is the total queue size, not today's load.",
  },
  dailyGoal: {
    title: "Daily goal",
    body: "A personal target for reviews per day. It shapes today's progress bar and the Goal row in the projection; it does not hide terms from you.",
  },
  repeatInterval: {
    title: "Repeat interval",
    body: "The median gap between two reviews of the same term. Longer gaps mean the term returns across days instead of within one sitting.",
  },
  firstReviewLatency: {
    title: "First review after capture",
    body: "The median time between saving a term and rating it for the first time. Shorter is better: the word is still fresh.",
  },
  sameDayRepeats: {
    title: "Same-day repeats",
    body: "Reviews of the same term more than once on the same day. A few are normal; a large share means the queue loops back too soon.",
  },
  sameSittingRepeats: {
    title: "Same-sitting repeats",
    body: "The same term rated twice within 45 minutes. These repeats add effort without much memory benefit.",
  },
  measuredPace: {
    title: "Measured pace",
    body: "The median seconds between two saved reviews inside a sitting. Very low values suggest quick recognition checks rather than recall.",
  },
  queueTurnover: {
    title: "Queue turnover",
    body: "Days needed to review the whole queue once at this pace, after subtracting the 72-hour cooldown.",
  },
  backlogClears: {
    title: "Backlog clears",
    body: "Days until never-reviewed terms are cleared while new terms keep arriving at your last-7-day pace. “Stalls” means inflow is faster than this pace.",
  },
  planningTime: {
    title: "Planning time",
    body: "A rough daily time budget: each review is priced at about 40 seconds to read the card, recall, and rate it.",
  },
  wib: {
    title: "WIB time",
    body: "Times use WIB (UTC+7), the app's calendar time zone. Reviews are grouped by WIB day and hour.",
  },
  stubborn: {
    title: "Stubborn term",
    body: "A term with five or more reviews that has still not reached Known. A fresh context or mnemonic usually helps more than another queue pass.",
  },
} as const satisfies Record<string, { title: string; body: string }>;

export type GlossaryTermId = keyof typeof GLOSSARY;
