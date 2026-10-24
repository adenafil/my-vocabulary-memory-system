import type { Recognition } from "@/types/api";
import type { StatsMovement, StatsMovementWeek } from "@/types/api";
import { recognitionLabel } from "@/lib/tones";

const ORDER: Recognition[] = ["unknown", "familiar", "uncertain", "known"];
const UP_CELLS = ["bg-sticker-lime/15", "bg-sticker-lime/35", "bg-sticker-lime/55", "bg-sticker-lime/80"];
const DOWN_CELLS = ["bg-destructive/10", "bg-destructive/25", "bg-destructive/40", "bg-destructive/55"];

function level(count: number, max: number): number {
  if (count <= 0 || max <= 0) return 0;
  return Math.min(3, Math.ceil((count / max) * 4) - 1);
}

function cellTone(previous: Recognition, next: Recognition, count: number, max: number): string {
  if (count <= 0) return "bg-muted/40 text-muted-foreground";
  const previousIndex = ORDER.indexOf(previous);
  const nextIndex = ORDER.indexOf(next);
  if (previousIndex === nextIndex) return "bg-muted/70";
  return previousIndex < nextIndex
    ? UP_CELLS[level(count, max)] ?? UP_CELLS[0]!
    : DOWN_CELLS[level(count, max)] ?? DOWN_CELLS[0]!;
}

function weekLabel(date: string): string {
  return new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
}

function dayOfMonth(date: string): string {
  return new Intl.DateTimeFormat(undefined, { day: "numeric", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
}

function SummaryTile({ label, value, hint, tone = "plain" }: { label: string; value: string; hint: string; tone?: "plain" | "up" | "down" }) {
  const background = tone === "up" ? "bg-sticker-lime/30" : tone === "down" ? "bg-destructive/10" : "bg-muted/20";
  return <div className={`rounded-xl border-2 border-ink p-3 ${background}`}>
    <dt className="font-mono text-[10px] font-bold uppercase tracking-[0.1em] text-muted-foreground">{label}</dt>
    <dd className="mt-1 text-2xl font-black leading-none">{value}</dd>
    <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.06em] text-muted-foreground">{hint}</p>
  </div>;
}

function Matrix({ movement }: { movement: StatsMovement }) {
  // Scale only against off-diagonal cells: the diagonal is a status, not a move,
  // and it would otherwise wash out every interesting transition.
  const max = Math.max(1, ...ORDER.flatMap((previous) => ORDER.filter((next) => next !== previous).map((next) => movement.matrix[previous][next])));
  return <div className="min-w-0">
    <h3 className="text-sm font-black uppercase tracking-[0.06em]">Transition matrix</h3>
    <p className="mt-1 text-[11px] leading-snug text-muted-foreground">Rows are the previous rating, columns the next. The diagonal means the term stayed put.</p>
    <div className="mt-3 overflow-x-auto">
      <table className="w-full min-w-[20rem] border-collapse text-xs">
        <caption className="sr-only">All-time recognition moves from one review to the next</caption>
        <thead>
          <tr>
            <th scope="col" className="border-2 border-ink bg-muted/40 px-2 py-1.5 text-left font-mono text-[9px] font-bold uppercase tracking-wider">From \ To</th>
            {ORDER.map((recognition) => <th key={recognition} scope="col" className="border-2 border-ink bg-muted/40 px-2 py-1.5 font-mono text-[9px] font-bold uppercase tracking-wider">{recognitionLabel[recognition]}</th>)}
          </tr>
        </thead>
        <tbody>
          {ORDER.map((previous) => <tr key={previous}>
            <th scope="row" className="border-2 border-ink bg-muted/40 px-2 py-1.5 text-left font-mono text-[9px] font-bold uppercase tracking-wider">{recognitionLabel[previous]}</th>
            {ORDER.map((next) => {
              const count = movement.matrix[previous][next];
              return <td key={next} aria-label={`${recognitionLabel[previous]} to ${recognitionLabel[next]}: ${count} moves`} className={`border-2 border-ink px-2 py-1.5 text-center font-mono font-bold ${cellTone(previous, next, count, max)}`}>
                {count === 0 ? "·" : count.toLocaleString()}
              </td>;
            })}
          </tr>)}
        </tbody>
      </table>
    </div>
  </div>;
}

function Trend({ weeks }: { weeks: StatsMovementWeek[] }) {
  const totals = weeks.map((week) => week.up + week.flat + week.down);
  const max = Math.max(1, ...totals.map((total) => Math.sqrt(total)));

  return <div className="min-w-0">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h3 className="text-sm font-black uppercase tracking-[0.06em]">Last 8 weeks</h3>
      <div className="flex flex-wrap items-center gap-2.5 font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
        <span className="inline-flex items-center gap-1"><span aria-hidden className="size-2 rounded-sm border border-ink/30 bg-sticker-lime" /> Up</span>
        <span className="inline-flex items-center gap-1"><span aria-hidden className="size-2 rounded-sm border border-ink/30 bg-muted-foreground/30" /> Flat</span>
        <span className="inline-flex items-center gap-1"><span aria-hidden className="size-2 rounded-sm border border-ink/30 bg-destructive/70" /> Down</span>
      </div>
    </div>
    <p className="mt-1 text-[11px] leading-snug text-muted-foreground">Moves counted by the week of the later review. Bar height uses a square-root scale so quieter weeks stay visible.</p>
    <ol className="mt-3 flex h-32 items-end gap-1.5" aria-label="Rating moves over the last eight weeks">
      {weeks.map((week) => {
        const total = week.up + week.flat + week.down;
        const barHeight = total === 0 ? 0 : (Math.sqrt(total) / max) * 100;
        const segment = (value: number) => total === 0 ? 0 : (value / total) * barHeight;
        return <li key={week.startDate} aria-label={`Week of ${weekLabel(week.startDate)}: ${week.up} up, ${week.flat} flat, ${week.down} down`} className={`flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1 rounded-sm border-2 p-0.5 ${week.isCurrent ? "border-ink bg-sticker-yellow/10" : "border-transparent"}`}>
          <span aria-hidden className="flex h-24 w-full flex-col justify-end gap-px overflow-hidden">
            {total === 0
              ? <span className="h-0.5 w-full rounded-full bg-muted-foreground/30" />
              : <>
                <span className="w-full rounded-t-sm bg-sticker-lime" style={{ height: `${segment(week.up)}%` }} />
                <span className="w-full bg-muted-foreground/30" style={{ height: `${segment(week.flat)}%` }} />
                <span className="w-full rounded-b-sm bg-destructive/70" style={{ height: `${segment(week.down)}%` }} />
              </>}
          </span>
          <span aria-hidden className={`w-full truncate text-center font-mono text-[8px] uppercase leading-none sm:text-[9px] ${week.isCurrent ? "font-black" : "text-muted-foreground"}`}>
            {week.isCurrent ? "Now" : <><span className="sm:hidden">{dayOfMonth(week.startDate)}</span><span className="hidden sm:inline">{weekLabel(week.startDate)}</span></>}
          </span>
        </li>;
      })}
    </ol>
  </div>;
}

export function MovementPanel({ movement }: { movement: StatsMovement }) {
  const { allTime } = movement;
  return <section aria-labelledby="movement-title" className="rounded-2xl border-2 border-ink bg-card p-5 shadow-hard">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <p className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">Every repeat, measured</p>
        <h2 id="movement-title" className="mt-1 text-2xl font-black">How ratings move</h2>
      </div>
      <p className={`font-mono text-[11px] font-bold uppercase tracking-[0.1em] ${allTime.net < 0 ? "text-destructive" : "text-muted-foreground"}`}>Net {allTime.net > 0 ? "+" : ""}{allTime.net.toLocaleString()} all time</p>
    </div>

    <dl className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
      <SummaryTile label="Moved up" value={allTime.up.toLocaleString()} hint="one rung higher" tone="up" />
      <SummaryTile label="Stayed put" value={allTime.flat.toLocaleString()} hint="same rating" />
      <SummaryTile label="Moved down" value={allTime.down.toLocaleString()} hint="one rung lower" tone="down" />
      <SummaryTile label="Reached known" value={allTime.gainedKnown.toLocaleString()} hint={`${allTime.lostKnown.toLocaleString()} slipped back`} />
    </dl>

    <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <Matrix movement={movement} />
      <div className="min-w-0 border-t-2 border-border pt-4 lg:border-l-2 lg:border-t-0 lg:pl-5 lg:pt-0"><Trend weeks={movement.weeks} /></div>
    </div>

    <p className="mt-4 text-[11px] leading-snug text-muted-foreground">A move is one saved review compared with the previous saved review of the same term. Up means the new rating sits higher on the Unknown → Familiar → Uncertain → Known ladder.</p>
  </section>;
}
