import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getStatsReviewHealth } from "@/features/terms/term-api";
import { cn } from "@/lib/utils";
import { usePreferences, useUpdatePreferences } from "./use-preferences";

export const REVIEW_GOAL_MIN = 10;
export const REVIEW_GOAL_MAX = 300;
export const REVIEW_INTERVAL_MIN = 1;
export const REVIEW_INTERVAL_MAX = 365;
export const REVIEW_INTERVAL_PRESETS = [7, 14, 21, 30] as const;

function dayLabel(days: number): string {
  return `${days} ${days === 1 ? "day" : "days"}`;
}

export function ReviewSpacingSetting() {
  const preferences = usePreferences();
  const update = useUpdatePreferences();
  const current = preferences.data?.reviewIntervalDays ?? 7;
  const [custom, setCustom] = useState(String(current));

  useEffect(() => setCustom(String(current)), [current]);

  const parsed = Number(custom);
  const valid = Number.isInteger(parsed) && parsed >= REVIEW_INTERVAL_MIN && parsed <= REVIEW_INTERVAL_MAX;

  return <section className="rounded-2xl border-2 border-ink bg-card p-5 shadow-hard" aria-labelledby="review-spacing-title">
    <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.16em] text-muted-foreground">Review spacing</p>
    <h2 id="review-spacing-title" className="mt-1 text-xl font-black">Every term rests for {dayLabel(current)}.</h2>
    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">After you rate a term, it stays out of the queue for this long. Changing the setting applies to every term immediately, counted from its latest review.</p>

    <div role="group" aria-label="Review spacing presets" className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
      {REVIEW_INTERVAL_PRESETS.map((days) => {
        const active = current === days;
        return <button
          key={days}
          type="button"
          aria-pressed={active}
          disabled={update.isPending}
          onClick={() => update.mutate({ reviewIntervalDays: days })}
          className={cn(
            "min-h-11 rounded-xl border-2 px-3 font-heading text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50 disabled:opacity-50",
            active ? "border-sticker-ink bg-primary text-sticker-ink shadow-hard-sm" : "border-ink bg-card hover:bg-secondary",
          )}
        >
          {dayLabel(days)}
        </button>;
      })}
    </div>

    <form
      className="mt-4 flex flex-wrap items-end gap-3 border-t-2 border-border pt-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (valid) update.mutate({ reviewIntervalDays: parsed });
      }}
    >
      <div>
        <Label htmlFor="review-interval-custom">Custom spacing</Label>
        <div className="mt-1 flex items-center gap-2">
          <Input
            id="review-interval-custom"
            type="number"
            inputMode="numeric"
            min={REVIEW_INTERVAL_MIN}
            max={REVIEW_INTERVAL_MAX}
            step={1}
            value={custom}
            onChange={(event) => setCustom(event.target.value)}
            className="w-28 font-mono text-lg font-bold"
            aria-describedby="review-interval-help"
          />
          <span className="text-sm font-semibold text-muted-foreground">days</span>
        </div>
      </div>
      <Button type="submit" disabled={!valid || update.isPending || parsed === current}>{update.isPending ? "Saving…" : "Save spacing"}</Button>
      <p id="review-interval-help" className="w-full text-xs leading-snug text-muted-foreground">Anywhere from {REVIEW_INTERVAL_MIN} to {REVIEW_INTERVAL_MAX} days. Presets are shortcuts, not limits.</p>
    </form>
  </section>;
}

export function DailyGoalSetting() {
  const preferences = usePreferences();
  const health = useQuery({ queryKey: ["stats-review-health"], queryFn: getStatsReviewHealth });
  const update = useUpdatePreferences();
  const current = preferences.data?.reviewDailyGoal ?? 60;
  const [draft, setDraft] = useState(String(current));

  useEffect(() => setDraft(String(current)), [current]);

  const parsed = Number(draft);
  const valid = Number.isInteger(parsed) && parsed >= REVIEW_GOAL_MIN && parsed <= REVIEW_GOAL_MAX;
  const suggested = health.data?.projection.suggestedDailyReviews;

  return <section className="rounded-2xl border-2 border-ink bg-card p-5 shadow-hard" aria-labelledby="daily-goal-title">
    <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.16em] text-muted-foreground">Daily review goal</p>
    <h2 id="daily-goal-title" className="mt-1 text-xl font-black">{current.toLocaleString()} reviews a day.</h2>
    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">A personal target for how many reviews you want to finish each day. It shapes the progress bar and projections; it never hides terms from you.</p>

    <form
      className="mt-4 flex flex-wrap items-end gap-3 border-t-2 border-border pt-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (valid) update.mutate({ reviewDailyGoal: parsed });
      }}
    >
      <div>
        <Label htmlFor="review-daily-goal-setting">Reviews per day</Label>
        <Input
          id="review-daily-goal-setting"
          type="number"
          inputMode="numeric"
          min={REVIEW_GOAL_MIN}
          max={REVIEW_GOAL_MAX}
          step={1}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          className="mt-1 w-28 font-mono text-lg font-bold"
          aria-describedby="review-daily-goal-setting-help"
        />
      </div>
      <Button type="submit" disabled={!valid || update.isPending || parsed === current}>{update.isPending ? "Saving…" : "Save goal"}</Button>
      {suggested !== undefined && suggested !== parsed && <Button type="button" variant="secondary" onClick={() => setDraft(String(suggested))}>Use suggested {suggested}</Button>}
    </form>
    <p id="review-daily-goal-setting-help" className="mt-2 text-xs leading-snug text-muted-foreground">
      Between {REVIEW_GOAL_MIN} and {REVIEW_GOAL_MAX}.
      {suggested !== undefined ? ` The suggestion follows your recent inflow and leaves room to drain the backlog.` : " A steady target beats a heroic one."}
    </p>
  </section>;
}
