import { Clock } from "@phosphor-icons/react";
import { Sticker } from "@/components/ui/sticker";
import { StatsHint } from "@/features/stats/stats-hint";

function padHour(hour: number): string {
  return String(hour).padStart(2, "0");
}

export function ReviewHoursPanel({ hours }: { hours: Array<{ hour: number; reviews: number }> }) {
  const max = Math.max(0, ...hours.map((entry) => entry.reviews));
  const peak = max > 0 ? hours.reduce((best, entry) => entry.reviews > best.reviews ? entry : best, hours[0]!) : null;
  const total = hours.reduce((sum, entry) => sum + entry.reviews, 0);

  return <section aria-labelledby="review-hours-title" className="flex h-full flex-col rounded-2xl border-2 border-ink bg-card p-5 shadow-hard">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <p className="flex items-center gap-1.5 font-mono text-[0.6875rem] font-bold uppercase tracking-[0.16em] text-muted-foreground">Last 30 days, WIB <StatsHint term="wib" /></p>
        <h2 id="review-hours-title" className="mt-1 text-2xl font-black">When you review</h2>
      </div>
      <Sticker tone="purple"><Clock weight="bold" aria-hidden className="size-3.5" />{total.toLocaleString()} reviews</Sticker>
    </div>

    {total === 0 ? <div className="mt-5 flex flex-1 items-center"><p className="w-full rounded-xl border-2 border-dashed border-ink bg-muted/40 p-6 text-center text-sm text-muted-foreground">No reviews in the last 30 days yet.</p></div>
      : <>
        <ol className="mt-5 flex min-h-24 flex-1 items-end gap-1" aria-label="Reviews by hour of day over the last 30 days">
          {hours.map((entry) => <li key={entry.hour} aria-label={`${padHour(entry.hour)}:00: ${entry.reviews} reviews`} className="flex h-full min-w-0 flex-1 items-end">
            <span
              aria-hidden
              className={`block w-full rounded-t-sm border border-ink/30 ${peak && entry.hour === peak.hour ? "bg-sticker-pink" : "bg-muted-foreground/25"}`}
              style={{ height: entry.reviews === 0 ? "2px" : `${Math.max(4, (entry.reviews / max) * 100)}%` }}
            />
          </li>)}
        </ol>
        <div aria-hidden className="mt-1 flex gap-1">
          {hours.map((entry) => <span key={entry.hour} className="min-w-0 flex-1 text-center font-mono text-[0.6875rem] uppercase text-muted-foreground sm:text-[0.6875rem]">{entry.hour % 3 === 0 ? padHour(entry.hour) : ""}</span>)}
        </div>
        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
          {peak ? <>You review most between <strong className="font-bold text-foreground">{padHour(peak.hour)}:00–{padHour((peak.hour + 1) % 24)}:00</strong> ({peak.reviews.toLocaleString()} reviews). A reminder near that hour lands when you already sit down to work.</> : "Review times appear here once you rate a card."}
        </p>
      </>}
  </section>;
}
