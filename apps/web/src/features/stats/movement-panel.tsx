import type { Recognition } from "@/types/api";
import type { StatsMovement, StatsMovementWeek } from "@/types/api";
import { StatTile } from "@/features/stats/stat-tile";
import { StatsHint } from "@/features/stats/stats-hint";
import { recognitionLabel } from "@/lib/tones";

const ORDER: Recognition[] = ["unknown", "familiar", "uncertain", "known"];
const RANK: Record<Recognition, number> = { unknown: 0, familiar: 1, uncertain: 2, known: 3 };

type BucketKey = "down2" | "down1" | "flat" | "up1" | "up2";

export type MovementBucket = {
  key: BucketKey;
  label: string;
  bar: string;
  count: number;
};

const BUCKETS: Array<Omit<MovementBucket, "count">> = [
  { key: "down2", label: "Slipped 2+", bar: "bg-destructive/60" },
  { key: "down1", label: "Slipped 1", bar: "bg-destructive/30" },
  { key: "flat", label: "Stayed", bar: "bg-muted-foreground/30" },
  { key: "up1", label: "Climbed 1", bar: "bg-sticker-lime/50" },
  { key: "up2", label: "Climbed 2+", bar: "bg-sticker-lime/85" },
];

/** Fold the 4x4 transition table into five move-size buckets. */
export function movementBuckets(matrix: StatsMovement["matrix"]): MovementBucket[] {
  const counts: Record<BucketKey, number> = { down2: 0, down1: 0, flat: 0, up1: 0, up2: 0 };
  for (const previous of ORDER) {
    for (const next of ORDER) {
      const delta = RANK[next] - RANK[previous];
      const key: BucketKey = delta <= -2 ? "down2" : delta === -1 ? "down1" : delta === 0 ? "flat" : delta === 1 ? "up1" : "up2";
      counts[key] += matrix[previous][next];
    }
  }
  return BUCKETS.map((bucket) => ({ ...bucket, count: counts[bucket.key] }));
}

type MovePair = { previous: Recognition; next: Recognition; count: number };

function mostCommonMoves(matrix: StatsMovement["matrix"]): { climb: MovePair | null; slip: MovePair | null } {
  let climb: MovePair | null = null;
  let slip: MovePair | null = null;
  for (const previous of ORDER) {
    for (const next of ORDER) {
      const count = matrix[previous][next];
      if (count <= 0) continue;
      const delta = RANK[next] - RANK[previous];
      if (delta > 0 && (!climb || count > climb.count)) climb = { previous, next, count };
      if (delta < 0 && (!slip || count > slip.count)) slip = { previous, next, count };
    }
  }
  return { climb, slip };
}

function signed(value: number): string {
  return `${value > 0 ? "+" : ""}${value.toLocaleString()}`;
}

function weekLabel(date: string): string {
  return new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
}

function leadSentence(allTime: StatsMovement["allTime"], total: number): string {
  const flatShare = Math.round((allTime.flat / total) * 100);
  const start = `Across all ${total.toLocaleString()} repeat reviews, ${flatShare}% stayed put.`;
  if (allTime.up === 0 && allTime.down === 0) return `${start} No rating has moved yet.`;
  if (allTime.up === allTime.down) return `${start} Climbs and slips are tied at ${allTime.up.toLocaleString()}.`;
  return allTime.up > allTime.down
    ? `${start} Climbs beat slips ${allTime.up.toLocaleString()} to ${allTime.down.toLocaleString()}.`
    : `${start} Slips beat climbs ${allTime.down.toLocaleString()} to ${allTime.up.toLocaleString()}.`;
}

function MovementSpread({ movement, buckets }: { movement: StatsMovement; buckets: MovementBucket[] }) {
  const max = Math.max(1, ...buckets.map((bucket) => bucket.count));
  const { climb, slip } = mostCommonMoves(movement.matrix);

  return <div className="min-w-0">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h3 className="flex items-center gap-2 text-sm font-black uppercase tracking-[0.06em]">How far ratings moved <StatsHint term="movementSpread" /></h3>
      <span className="font-mono text-[0.6875rem] uppercase tracking-wider text-muted-foreground">All time</span>
    </div>
    <p className="mt-1 text-[0.6875rem] leading-snug text-muted-foreground">Each bar counts repeat reviews by how many rungs the rating moved. A rung is one step on Unknown → Familiar → Uncertain → Known.</p>
    <dl className="mt-3 space-y-1.5" aria-label="Rating moves by size">
      {buckets.map((bucket) => {
        const width = bucket.count === 0 ? 0 : Math.max(2, (bucket.count / max) * 100);
        return <div key={bucket.key} className="grid grid-cols-[6rem_minmax(0,1fr)_3.5rem] items-center gap-2">
          <dt className="font-mono text-[0.6875rem] font-bold uppercase tracking-wider text-muted-foreground">{bucket.label}</dt>
          <dd className="min-w-0">
            <div aria-hidden className="h-4 overflow-hidden rounded-sm border border-ink/25 bg-muted/30">
              <div className={`h-full ${bucket.bar}`} style={{ width: `${width}%` }} />
            </div>
          </dd>
          <dd className="text-right font-mono text-xs font-bold">{bucket.count.toLocaleString()}</dd>
        </div>;
      })}
    </dl>
    {(climb || slip) && <p className="mt-3 text-[0.6875rem] leading-snug text-muted-foreground">
      {climb ? <>Most common climb: <strong className="font-bold text-foreground">{recognitionLabel[climb.previous]} → {recognitionLabel[climb.next]}</strong> ({climb.count.toLocaleString()}).</> : null}
      {climb && slip ? " " : null}
      {slip ? <>Most common slip: <strong className="font-bold text-foreground">{recognitionLabel[slip.previous]} → {recognitionLabel[slip.next]}</strong> ({slip.count.toLocaleString()}).</> : null}
    </p>}
  </div>;
}

function WeeklyButterfly({ weeks }: { weeks: StatsMovementWeek[] }) {
  const max = Math.max(1, ...weeks.flatMap((week) => [week.up, week.down]));

  return <div className="min-w-0">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h3 className="flex items-center gap-2 text-sm font-black uppercase tracking-[0.06em]">Climbs vs slips by week <StatsHint term="lastEightWeeks" /></h3>
      <span className="font-mono text-[0.6875rem] uppercase tracking-wider text-muted-foreground">Last 8 weeks</span>
    </div>
    <p className="mt-1 text-[0.6875rem] leading-snug text-muted-foreground">Each row counts moves by the week of the later review. Flat reviews are left out; the current week is still in progress.</p>
    <div className="mt-3 grid grid-cols-[3.5rem_minmax(0,1fr)_3.5rem] items-center gap-2 font-mono text-[0.6875rem] uppercase tracking-wider text-muted-foreground">
      <span aria-hidden />
      <span className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1"><span aria-hidden className="size-2 rounded-sm border border-ink/30 bg-destructive/70" /> Slipped</span>
        <span className="inline-flex items-center gap-1">Climbed <span aria-hidden className="size-2 rounded-sm border border-ink/30 bg-sticker-lime" /></span>
      </span>
      <span className="text-right">Net</span>
    </div>
    <ol className="mt-1 space-y-1" aria-label="Weekly climbs and slips">
      {weeks.map((week) => {
        const net = week.up - week.down;
        const empty = week.up + week.down === 0;
        const netClass = empty ? "text-muted-foreground" : net < 0 ? "text-destructive" : "text-foreground";
        const label = week.isCurrent ? "This week so far" : `Week of ${weekLabel(week.startDate)}`;
        return <li key={week.startDate} aria-label={`${label}: ${week.up} climbed, ${week.flat} flat, ${week.down} slipped, net ${signed(net)}`} className={`grid grid-cols-[3.5rem_minmax(0,1fr)_3.5rem] items-center gap-2 rounded-sm px-1 py-0.5 ${week.isCurrent ? "bg-sticker-yellow/25" : ""}`}>
          <span aria-hidden className={`truncate font-mono text-[0.6875rem] uppercase leading-none ${week.isCurrent ? "font-black" : "text-muted-foreground"}`}>{week.isCurrent ? "Now*" : weekLabel(week.startDate)}</span>
          <span aria-hidden className="relative flex h-4 items-center">
            <span className="absolute inset-y-0 left-1/2 w-px bg-ink/20" />
            <span className="flex h-4 w-1/2 items-center justify-end">
              {week.down > 0 && <span className="h-2.5 rounded-l-sm border border-r-0 border-ink/30 bg-destructive/60" style={{ width: `${Math.max(2, (week.down / max) * 100)}%` }} />}
            </span>
            <span className="flex h-4 w-1/2 items-center justify-start">
              {week.up > 0 && <span className="h-2.5 rounded-r-sm border border-l-0 border-ink/30 bg-sticker-lime" style={{ width: `${Math.max(2, (week.up / max) * 100)}%` }} />}
            </span>
          </span>
          <span aria-hidden className={`text-right font-mono text-[0.6875rem] font-bold ${netClass}`}>{empty ? "—" : signed(net)}</span>
        </li>;
      })}
    </ol>
    <p className="mt-2 text-[0.6875rem] leading-snug text-muted-foreground">* This week is still in progress. The number on the right is climbs minus slips.</p>
  </div>;
}

export function MovementPanel({ movement }: { movement: StatsMovement }) {
  const { allTime } = movement;
  const total = allTime.up + allTime.flat + allTime.down;
  const buckets = movementBuckets(movement.matrix);
  const countOf = (key: BucketKey) => buckets.find((bucket) => bucket.key === key)?.count ?? 0;
  const flatShare = total === 0 ? 0 : Math.round((allTime.flat / total) * 100);
  const net = allTime.up - allTime.down;
  const knownNet = allTime.gainedKnown - allTime.lostKnown;

  if (total === 0) return <section aria-labelledby="movement-title" className="rounded-2xl border-2 border-ink bg-card p-5 shadow-hard">
    <div>
      <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.16em] text-muted-foreground">Every repeat, measured</p>
      <h2 id="movement-title" className="mt-1 flex items-center gap-2 text-2xl font-black">How ratings move <StatsHint term="ratingLadder" /></h2>
    </div>
    <p className="mt-5 rounded-2xl border-2 border-dashed border-ink bg-muted/40 p-6 text-center text-sm text-muted-foreground">No repeat reviews yet. Rate the same term twice and its move will appear here.</p>
  </section>;

  return <section aria-labelledby="movement-title" className="rounded-2xl border-2 border-ink bg-card p-5 shadow-hard">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.16em] text-muted-foreground">Every repeat, measured</p>
        <h2 id="movement-title" className="mt-1 flex items-center gap-2 text-2xl font-black">How ratings move <StatsHint term="ratingLadder" /></h2>
      </div>
      <p className={`flex items-center gap-1.5 font-mono text-[0.6875rem] font-bold uppercase tracking-[0.1em] ${net < 0 ? "text-destructive" : "text-muted-foreground"}`}>Net {signed(net)} all time <StatsHint term="netMovement" /></p>
    </div>

    <p className="mt-3 rounded-xl border-2 border-ink bg-sticker-yellow/30 px-3 py-2 text-sm leading-snug">{leadSentence(allTime, total)}</p>

    <dl className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
      <StatTile label="Climbed" value={allTime.up.toLocaleString()} hint={`${countOf("up1").toLocaleString()} one rung · ${countOf("up2").toLocaleString()} two or more`} tone="up" />
      <StatTile label="Stayed" value={allTime.flat.toLocaleString()} hint={`${flatShare}% of repeat reviews`} />
      <StatTile label="Slipped" value={allTime.down.toLocaleString()} hint={`${countOf("down1").toLocaleString()} one rung · ${countOf("down2").toLocaleString()} two or more`} tone="down" />
      <StatTile label="Reached known" value={allTime.gainedKnown.toLocaleString()} term="reachedKnown" hint={`${allTime.lostKnown.toLocaleString()} fell out · net ${signed(knownNet)}`} />
    </dl>

    <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <MovementSpread movement={movement} buckets={buckets} />
      <div className="min-w-0 border-t-2 border-border pt-4 lg:border-l-2 lg:border-t-0 lg:pl-5 lg:pt-0"><WeeklyButterfly weeks={movement.weeks} /></div>
    </div>

    <p className="mt-4 text-[0.6875rem] leading-snug text-muted-foreground">A move compares one saved review with the previous saved review of the same term. A term can contribute several moves; first reviews have no previous rating, so they are not counted.</p>
  </section>;
}
