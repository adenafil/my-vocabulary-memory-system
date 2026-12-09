import { Fire } from "@phosphor-icons/react";
import { Sticker } from "@/components/ui/sticker";
import { StatsHint } from "@/features/stats/stats-hint";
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

function ReviewBars({ current, previous }: { current: StatsRecapWeek; previous: StatsRecapWeek }) {
  const max = Math.max(1, ...current.days.map((day) => day.reviews), ...previous.days.map((day) => day.reviews));
  return <div className="min-w-0">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h3 className="text-sm font-black uppercase tracking-[0.06em]">Reviews by day</h3>
      <div className="flex items-center gap-3 font-mono text-[0.6875rem] uppercase tracking-wider text-muted-foreground">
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
          <span aria-hidden className="font-mono text-[0.6875rem] font-bold uppercase text-muted-foreground">{weekdayLabel(day.date)}</span>
          <span aria-hidden className="font-mono text-[0.6875rem] font-bold">{day.reviews.toLocaleString()}</span>
        </li>;
      })}
    </ol>
  </div>;
}

/** One quiet sentence for the week, replacing the tile grid and the breakdown list. */
function summarySentence(current: StatsRecapWeek, previous: StatsRecapWeek): string {
  const totals = current.totals;
  const elapsed = Math.max(1, current.daysElapsed);
  const before = summarizeDays(previous.days.slice(0, elapsed));
  const delta = totals.reviews - before.reviews;
  const comparison = elapsed < 7 ? "from the same point last week" : "than last week";
  const deltaText = delta > 0
    ? `up ${delta.toLocaleString()} ${comparison}`
    : delta < 0
      ? `down ${Math.abs(delta).toLocaleString()} ${comparison}`
      : `level with ${elapsed < 7 ? "the same point last week" : "last week"}`;
  const soFar = elapsed < 7 ? " so far" : "";
  return `${totals.reviews.toLocaleString()} reviews this week${soFar} (${deltaText}), ${totals.newTerms.toLocaleString()} new terms, ${totals.up.toLocaleString()} ratings up and ${totals.down.toLocaleString()} down, active on ${totals.activeDays} of ${elapsed} days.`;
}

export function WeeklyRecap({ current, previous, streak }: { current: StatsRecapWeek; previous: StatsRecapWeek; streak: StatsLearningStreak }) {
  return <section aria-labelledby="weekly-recap-title" className="rounded-2xl border-2 border-ink bg-card p-5 shadow-hard">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.16em] text-muted-foreground">Week of {rangeLabel(current)}</p>
        <h2 id="weekly-recap-title" className="mt-1 text-2xl font-black">This week</h2>
      </div>
      <div className="flex flex-col items-end gap-1">
        <div className="flex items-center gap-1.5">
          <Sticker tone={streak.current > 0 ? "lime" : "paper"}>
            <Fire weight="bold" aria-hidden className="size-3.5" />
            {streak.current > 0 ? `${streak.current}-day streak` : "No streak yet"}
          </Sticker>
          <StatsHint term="streak" />
        </div>
        <span className="font-mono text-[0.6875rem] uppercase tracking-[0.08em] text-muted-foreground">Best {streak.longest} {streak.longest === 1 ? "day" : "days"}</span>
      </div>
    </div>

    <p className="mt-4 max-w-[72ch] text-base leading-relaxed">{summarySentence(current, previous)}</p>

    <div className="mt-5">
      <ReviewBars current={current} previous={previous} />
    </div>
  </section>;
}
