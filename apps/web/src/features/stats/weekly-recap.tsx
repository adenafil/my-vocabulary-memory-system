import { ArrowDownRight, ArrowUpRight, Fire } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { Sticker } from "@/components/ui/sticker";
import { formatCalendarDate } from "@/lib/utils";
import type { StatsLearningStreak, StatsRecapDay, StatsRecapWeek } from "@/types/api";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function dayOfWeek(date: string): number {
  return (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
}

function weekdayLabel(date: string): string {
  return WEEKDAYS[dayOfWeek(date)] ?? "";
}

function rangeLabel(week: StatsRecapWeek): string {
  const start = new Date(`${week.startDate}T00:00:00Z`);
  const end = new Date(`${week.endDate}T00:00:00Z`);
  const sameMonth = start.getUTCFullYear() === end.getUTCFullYear() && start.getUTCMonth() === end.getUTCMonth();
  if (sameMonth) {
    const monthYear = new Intl.DateTimeFormat(undefined, { month: "short", year: "numeric", timeZone: "UTC" }).format(end);
    return `${start.getUTCDate()}–${end.getUTCDate()} ${monthYear}`;
  }
  return `${new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", timeZone: "UTC" }).format(start)} – ${formatCalendarDate(week.endDate)}`;
}

function Delta({ current, previous, suffix = "vs last wk", goodDirection = "up" }: { current: number; previous: number; suffix?: string; goodDirection?: "up" | "down" }) {
  const delta = current - previous;
  if (delta === 0) return <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">same as last wk</span>;
  const good = goodDirection === "up" ? delta > 0 : delta < 0;
  const Icon = delta > 0 ? ArrowUpRight : ArrowDownRight;
  return <span className={`inline-flex items-center gap-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.08em] ${good ? "text-foreground" : "text-destructive"}`}>
    <Icon weight="bold" aria-hidden className="size-3" />
    {delta > 0 ? "+" : ""}{delta.toLocaleString()} {suffix}
  </span>;
}

/** The matching slice of last week, so a partial week is never compared with a full one. */
function summarizeDays(days: StatsRecapDay[]) {
  return days.reduce((total, day) => ({
    reviews: total.reviews + day.reviews,
    newTerms: total.newTerms + day.newTerms,
    sessions: total.sessions + day.sessions,
    up: total.up + day.up,
    down: total.down + day.down,
  }), { reviews: 0, newTerms: 0, sessions: 0, up: 0, down: 0 });
}

function Metric({ label, value, hint, accent = false }: { label: string; value: string; hint: ReactNode; accent?: boolean }) {
  return <div className={`rounded-xl border-2 border-ink p-3 ${accent ? "bg-sticker-yellow text-sticker-ink" : "bg-muted/20"}`}>
    <dt className={`font-mono text-[10px] font-bold uppercase tracking-[0.12em] ${accent ? "text-sticker-ink/70" : "text-muted-foreground"}`}>{label}</dt>
    <dd className="mt-1 text-2xl font-black leading-none tracking-[-0.02em]">{value}</dd>
    <div className={`mt-2 ${accent ? "text-sticker-ink/80" : ""}`}>{hint}</div>
  </div>;
}

function ReviewBars({ current, previous }: { current: StatsRecapWeek; previous: StatsRecapWeek }) {
  const max = Math.max(1, ...current.days.map((day) => day.reviews), ...previous.days.map((day) => day.reviews));
  return <div className="min-w-0">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h3 className="text-sm font-black uppercase tracking-[0.06em]">Reviews by day</h3>
      <div className="flex items-center gap-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
        <span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-sm border border-ink/30 bg-primary" /> This week</span>
        <span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-sm border border-ink/30 bg-muted-foreground/25" /> Last week</span>
      </div>
    </div>
    <ol className="mt-3 grid grid-cols-7 gap-1.5 sm:gap-2" aria-label="Reviews per day this week compared with last week">
      {current.days.map((day, index) => {
        const before = previous.days[index];
        const currentHeight = day.reviews === 0 ? "2px" : `${Math.max(3, (day.reviews / max) * 100)}%`;
        const previousHeight = !before || before.reviews === 0 ? "2px" : `${Math.max(3, (before.reviews / max) * 100)}%`;
        return <li key={day.date} aria-label={`${weekdayLabel(day.date)}: ${day.reviews} reviews this week, ${before?.reviews ?? 0} last week`} className="flex min-w-0 flex-col items-center gap-1">
          <div className="flex h-28 w-full items-end justify-center gap-1 border-b-2 border-ink/25">
            <span aria-hidden className="w-2 rounded-t-sm bg-muted-foreground/25" style={{ height: previousHeight }} />
            <span aria-hidden className={`w-3.5 rounded-t-sm border border-ink/30 ${day.reviews > 0 ? "bg-primary" : "bg-muted"}`} style={{ height: currentHeight }} />
          </div>
          <span aria-hidden className="font-mono text-[10px] font-bold uppercase text-muted-foreground">{weekdayLabel(day.date)}</span>
          <span aria-hidden className="font-mono text-[10px] font-bold">{day.reviews.toLocaleString()}</span>
        </li>;
      })}
    </ol>
  </div>;
}

export function WeeklyRecap({ current, previous, streak }: { current: StatsRecapWeek; previous: StatsRecapWeek; streak: StatsLearningStreak }) {
  const totals = current.totals;
  const elapsed = Math.max(1, current.daysElapsed);
  const before = summarizeDays(previous.days.slice(0, elapsed));
  const comparisonLabel = elapsed < 7 ? "vs last wk to date" : "vs last wk";

  return <section aria-labelledby="weekly-recap-title" className="rounded-2xl border-2 border-ink bg-card p-5 shadow-hard">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <p className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">Week of {rangeLabel(current)}</p>
        <h2 id="weekly-recap-title" className="mt-1 text-2xl font-black">This week</h2>
      </div>
      <div className="flex flex-col items-end gap-1">
        <Sticker tone={streak.current > 0 ? "lime" : "paper"}>
          <Fire weight="bold" aria-hidden className="size-3.5" />
          {streak.current > 0 ? `${streak.current}-day streak` : "No streak yet"}
        </Sticker>
        <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">Best {streak.longest} {streak.longest === 1 ? "day" : "days"}</span>
      </div>
    </div>

    <dl className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-6">
      <Metric label="Reviews" value={totals.reviews.toLocaleString()} accent hint={<Delta current={totals.reviews} previous={before.reviews} suffix={comparisonLabel} />} />
      <Metric label="New terms" value={totals.newTerms.toLocaleString()} hint={<Delta current={totals.newTerms} previous={before.newTerms} suffix={comparisonLabel} />} />
      <Metric label="Active days" value={`${totals.activeDays}/${elapsed}`} hint={<span className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">days with a review</span>} />
      <Metric label="Sessions" value={totals.sessions.toLocaleString()} hint={<Delta current={totals.sessions} previous={before.sessions} suffix={comparisonLabel} />} />
      <Metric label="Moved up" value={totals.up.toLocaleString()} hint={<Delta current={totals.up} previous={before.up} suffix={comparisonLabel} />} />
      <Metric label="Moved down" value={totals.down.toLocaleString()} hint={<Delta current={totals.down} previous={before.down} suffix={comparisonLabel} goodDirection="down" />} />
    </dl>

    <div className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      <ReviewBars current={current} previous={previous} />
      <div className="min-w-0 border-t-2 border-border pt-4 xl:border-l-2 xl:border-t-0 xl:pl-5 xl:pt-0">
        <h3 className="text-sm font-black uppercase tracking-[0.06em]">Where the week went</h3>
        <dl className="mt-3 space-y-2.5 text-sm">
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-muted-foreground">Captures</dt>
            <dd className="font-mono font-bold">{totals.captures.toLocaleString()} <span className="text-[10px] font-normal text-muted-foreground">/ {totals.curated.toLocaleString()} curated</span></dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-muted-foreground">Encounters</dt>
            <dd className="font-mono font-bold">{totals.encounters.toLocaleString()}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-muted-foreground">Reviews rated known</dt>
            <dd className="font-mono font-bold">{totals.known.toLocaleString()}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-muted-foreground">Reached known</dt>
            <dd className="font-mono font-bold">+{totals.gainedKnown.toLocaleString()} <span className="text-[10px] font-normal text-muted-foreground">−{totals.lostKnown.toLocaleString()} slipped</span></dd>
          </div>
          <div className="flex items-baseline justify-between gap-3 border-t-2 border-border pt-2.5">
            <dt className="text-muted-foreground">Net movement</dt>
            <dd className={`font-mono font-black ${totals.up - totals.down < 0 ? "text-destructive" : ""}`}>{totals.up - totals.down > 0 ? "+" : ""}{(totals.up - totals.down).toLocaleString()}</dd>
          </div>
        </dl>
        <p className="mt-3 text-[11px] leading-snug text-muted-foreground">Ratings run on the ladder Unknown → Familiar → Uncertain → Known. Net movement is up moves minus down moves for reviews saved this week.</p>
      </div>
    </div>
  </section>;
}
