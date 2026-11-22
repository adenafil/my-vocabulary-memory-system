import { CalendarBlank, Hourglass } from "@phosphor-icons/react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Sticker } from "@/components/ui/sticker";
import { StatsHint } from "@/features/stats/stats-hint";
import type { StatsDueForecast } from "@/types/api";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function weekdayLabel(date: string): string {
  return WEEKDAYS[(new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7] ?? "";
}

function monthDay(date: string): string {
  return new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
}

export function DueForecastPanel({ forecast, intervalDays }: { forecast: StatsDueForecast; intervalDays: number }) {
  const max = Math.max(1, ...forecast.days.map((day) => day.due));
  const horizonTotal = forecast.days.reduce((sum, day) => sum + day.due, 0);
  const restLabel = intervalDays === 1 ? "1-day" : `${intervalDays}-day`;

  return <section aria-labelledby="due-forecast-title" className="flex h-full flex-col rounded-2xl border-2 border-ink bg-card p-5 shadow-hard">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <p className="flex items-center gap-1.5 font-mono text-[0.6875rem] font-bold uppercase tracking-[0.16em] text-muted-foreground">Scheduled by the {restLabel} review spacing <StatsHint term="cooldown" /></p>
        <h2 id="due-forecast-title" className="mt-1 text-2xl font-black">Coming due</h2>
      </div>
      <Sticker tone="cyan">
        <CalendarBlank weight="bold" aria-hidden className="size-3.5" />
        {horizonTotal.toLocaleString()} in the next 7 days
      </Sticker>
    </div>

    <dl className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
      <div className="col-span-2 rounded-xl border-2 border-ink bg-sticker-lime p-3 text-sticker-ink sm:col-span-1">
        <dt className="flex items-center gap-1.5 font-mono text-[0.6875rem] font-bold uppercase tracking-[0.1em] text-current/70">Ready now <StatsHint term="readyNow" /></dt>
        <dd className="mt-1 text-2xl font-black leading-none">{forecast.readyNow.toLocaleString()}</dd>
      </div>
      <div className="rounded-xl border-2 border-ink bg-muted/20 p-3">
        <dt className="flex items-center gap-1.5 font-mono text-[0.6875rem] font-bold uppercase tracking-[0.1em] text-muted-foreground">Never reviewed <StatsHint term="neverReviewed" /></dt>
        <dd className="mt-1 text-2xl font-black leading-none">{forecast.neverReviewed.toLocaleString()}</dd>
      </div>
      <div className="rounded-xl border-2 border-ink bg-muted/20 p-3">
        <dt className="flex items-center gap-1.5 font-mono text-[0.6875rem] font-bold uppercase tracking-[0.1em] text-muted-foreground">Overdue <StatsHint term="overdue" /></dt>
        <dd className="mt-1 text-2xl font-black leading-none">{forecast.overdue.toLocaleString()}</dd>
      </div>
    </dl>

    <ol className="mt-5 grid grid-cols-7 gap-1.5" aria-label="Terms leaving cooldown over the next seven days">
      {forecast.days.map((day) => (
        <li key={day.date} aria-label={`${day.isToday ? "Today" : weekdayLabel(day.date)}: ${day.due} terms due`} className="flex min-w-0 flex-col items-center gap-1">
          <span aria-hidden className={`flex h-24 w-full items-end rounded-sm border-2 border-ink/30 ${day.isToday ? "bg-sticker-yellow/15" : "bg-muted/20"}`}>
            <span
              className={`block w-full rounded-t-sm border-b-2 border-ink/40 ${day.isToday ? "bg-sticker-yellow" : "bg-sticker-cyan/70"}`}
              style={{ height: day.due === 0 ? "2px" : `${Math.max(4, (day.due / max) * 100)}%` }}
            />
          </span>
          <span aria-hidden className={`font-mono text-[0.6875rem] font-bold uppercase ${day.isToday ? "text-foreground" : "text-muted-foreground"}`}>{day.isToday ? "Today" : weekdayLabel(day.date)}</span>
          <span aria-hidden className="font-mono text-[0.6875rem] uppercase tracking-wide text-muted-foreground">{monthDay(day.date)}</span>
          <span aria-hidden className="font-mono text-[0.6875rem] font-black">{day.due.toLocaleString()}</span>
        </li>
      ))}
    </ol>

    <Button asChild variant="secondary" size="sm" className="mt-4 self-start"><Link to="/review">Start a review session</Link></Button>

    <p className="mt-auto flex items-start gap-1.5 pt-4 text-[0.6875rem] leading-snug text-muted-foreground">
      <Hourglass weight="bold" aria-hidden className="mt-0.5 size-3.5 shrink-0" />
      Bars show how many terms leave their rest each day, so you can plan the load before it arrives.
    </p>
  </section>;
}
