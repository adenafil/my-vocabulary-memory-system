import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Sticker } from "@/components/ui/sticker";
import { StatTile } from "@/features/stats/stat-tile";
import { StatsHint } from "@/features/stats/stats-hint";
import { getStatsReviewHealth } from "@/features/terms/term-api";
import { api } from "@/lib/api-client";
import { TONE_BG, type Tone } from "@/lib/tones";
import type { Recognition, StatsReviewHealth, UserPreferences } from "@/types/api";

const GOAL_MIN = 10;
const GOAL_MAX = 300;

const number = (value: number): string => value.toLocaleString();

const recognitionRow: Array<{ key: Recognition; label: string; tone: Tone }> = [
  { key: "unknown", label: "Unknown", tone: "red" },
  { key: "familiar", label: "Familiar", tone: "cyan" },
  { key: "uncertain", label: "Uncertain", tone: "yellow" },
  { key: "known", label: "Known", tone: "lime" },
];

function Panel({ title, eyebrow, children, className = "" }: { title: string; eyebrow: string; children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl border-2 border-ink bg-card p-5 shadow-hard ${className}`}>
    <p className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">{eyebrow}</p>
    <h3 className="mt-1 text-xl font-black">{title}</h3>
    {children}
  </div>;
}

function RecognitionBar({ health }: { health: StatsReviewHealth }) {
  const eligible = health.queue.eligible;
  return <div className="mt-5">
    <div className="flex h-4 overflow-hidden rounded-full border-2 border-ink bg-muted" role="img" aria-label={`${number(eligible)} eligible terms by latest recognition`}>
      {recognitionRow.map((row) => {
        const count = health.queue.eligibleByRecognition[row.key];
        const width = eligible > 0 ? (count / eligible) * 100 : 0;
        if (width === 0) return null;
        return <div key={row.key} className={`${TONE_BG[row.tone]} border-r-2 border-ink last:border-r-0`} style={{ width: `${width}%` }} title={`${row.label}: ${number(count)}`} />;
      })}
    </div>
    <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
      {recognitionRow.map((row) => <div key={row.key} className="flex items-center justify-between gap-2 text-xs">
        <dt className="flex min-w-0 items-center gap-1.5 text-muted-foreground"><span className={`size-2.5 shrink-0 rounded-full border border-ink ${TONE_BG[row.tone]}`} aria-hidden />{row.label}</dt>
        <dd className="font-mono font-bold">{number(health.queue.eligibleByRecognition[row.key])}</dd>
      </div>)}
    </dl>
  </div>;
}

function GoalEditor({ health }: { health: StatsReviewHealth }) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState(String(health.pace.goal));

  useEffect(() => setDraft(String(health.pace.goal)), [health.pace.goal]);

  const save = useMutation({
    mutationFn: (goal: number) => api<UserPreferences>("/api/v1/me/preferences", {
      method: "PATCH",
      body: JSON.stringify({ reviewDailyGoal: goal }),
    }),
    onSuccess: (data) => {
      toast.success(`Daily review goal set to ${data.reviewDailyGoal}.`);
      queryClient.setQueryData(["preferences"], data);
      void queryClient.invalidateQueries({ queryKey: ["stats-review-health"] });
      void queryClient.invalidateQueries({ queryKey: ["review-progress"] });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "The goal could not be saved."),
  });

  const parsed = Number(draft);
  const valid = Number.isInteger(parsed) && parsed >= GOAL_MIN && parsed <= GOAL_MAX;
  const suggested = health.projection.suggestedDailyReviews;

  return <div className="mt-4 border-t-2 border-border pt-4">
    <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => { event.preventDefault(); if (valid) save.mutate(parsed); }}>
      <div>
        <div className="flex items-center gap-1.5">
          <label htmlFor="review-daily-goal" className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Reviews per day</label>
          <StatsHint term="dailyGoal" />
        </div>
        <Input id="review-daily-goal" type="number" inputMode="numeric" min={GOAL_MIN} max={GOAL_MAX} step={1} value={draft} onChange={(event) => setDraft(event.target.value)} className="mt-1 w-28 font-mono text-lg font-bold" aria-describedby="review-daily-goal-help" />
      </div>
      <Button type="submit" disabled={!valid || save.isPending || parsed === health.pace.goal}>{save.isPending ? "Saving…" : "Save goal"}</Button>
      {parsed !== suggested && <Button type="button" variant="secondary" onClick={() => setDraft(String(suggested))}>Use suggested {suggested}</Button>}
    </form>
    <p id="review-daily-goal-help" className="mt-2 text-xs leading-snug text-muted-foreground">Between {GOAL_MIN} and {GOAL_MAX}. The suggestion tracks a 7-day inflow of {health.pace.inflowPerDay.last7Days}/day with headroom to drain the backlog. Lower it once the backlog clears.</p>
  </div>;
}

function ProjectionTable({ health }: { health: StatsReviewHealth }) {
  const { current, scenarios } = health.projection;
  return <Panel title="What each pace buys you" eyebrow="Projection" className="mt-6">
    <p className="mt-1 max-w-3xl text-sm leading-relaxed text-muted-foreground">Backlog clears only while the pace outruns new terms, measured over the last 7 days.</p>
    <div className="mt-4 overflow-x-auto rounded-xl border-2 border-ink">
      <table className="w-full min-w-[38rem] border-collapse text-sm">
        <caption className="sr-only">Queue turnaround and backlog projection at different daily review counts</caption>
        <thead>
          <tr className="border-b-2 border-ink bg-muted/60 text-left font-mono text-[10px] uppercase tracking-[0.14em]">
            <th scope="col" className="px-3 py-2 font-bold">Pace</th>
            <th scope="col" className="px-3 py-2 font-bold"><span className="inline-flex items-center gap-1.5">Queue turnover <StatsHint term="queueTurnover" /></span></th>
            <th scope="col" className="px-3 py-2 font-bold"><span className="inline-flex items-center gap-1.5">Backlog clears <StatsHint term="backlogClears" /></span></th>
            <th scope="col" className="px-3 py-2 font-bold"><span className="inline-flex items-center gap-1.5">Planning time <StatsHint term="planningTime" /></span></th>
          </tr>
        </thead>
        <tbody>
          <tr className="border-b-2 border-border bg-sticker-yellow/30">
            <th scope="row" className="px-3 py-2 text-left font-bold">{current.rate}/day <span className="ml-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">now</span></th>
            <td className="px-3 py-2 font-mono">{current.turnaroundDays === null ? "—" : `${current.turnaroundDays} days`}</td>
            <td className="px-3 py-2 font-mono">{current.backlogDaysToClear === null ? "Stalls" : `${current.backlogDaysToClear} days`}</td>
            <td className="px-3 py-2 font-mono text-muted-foreground">—</td>
          </tr>
          {scenarios.map((scenario) => <tr key={scenario.reviewsPerDay} className={`border-b-2 border-border last:border-b-0 ${scenario.isGoal ? "bg-sticker-lime/40" : ""}`}>
            <th scope="row" className="px-3 py-2 text-left font-bold">
              {scenario.reviewsPerDay}/day
              {scenario.isGoal && <Badge className="ml-2 px-2 py-0.5 text-[10px]">Goal</Badge>}
            </th>
            <td className="px-3 py-2 font-mono">{scenario.turnaroundDays} days</td>
            <td className="px-3 py-2 font-mono">{scenario.backlogDaysToClear === null ? "Stalls" : `${scenario.backlogDaysToClear} days`}</td>
            <td className="px-3 py-2 font-mono">{scenario.minutesPerDay} min</td>
          </tr>)}
        </tbody>
      </table>
    </div>
    <p className="mt-3 text-xs leading-snug text-muted-foreground">Your measured pace is shown under Leakage.</p>
  </Panel>;
}

export function ReviewHealthSection() {
  const health = useQuery({ queryKey: ["stats-review-health"], queryFn: getStatsReviewHealth });

  if (health.isPending) return <section aria-label="Review health" className="mt-10"><Skeleton className="h-72 rounded-2xl" /></section>;
  if (health.isError) return <section aria-label="Review health" className="mt-10"><Alert>{health.error.message}</Alert></section>;

  const value = health.data;
  const queue = value.queue;
  const hasQueue = queue.reviewable > 0;
  const leakageRatio = value.pace.reviewsTotal > 0
    ? (value.leakage.sameDayRepeats / value.pace.reviewsTotal) * 100
    : 0;
  const today = value.pace.reviewsToday;
  const goal = value.pace.goal;
  const fill = goal > 0 ? Math.min(100, Math.round((today / goal) * 100)) : 0;

  return <section aria-label="Review health" className="mt-10">
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h2 className="text-2xl font-black">Review health</h2>
        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted-foreground">What is waiting, how fast the queue moves, and how often reviews repeat the same term. Every number comes from your review history.</p>
      </div>
      <p className="flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">{value.pace.activeDaysLast30Days} active {value.pace.activeDaysLast30Days === 1 ? "day" : "days"} in the last 30 <StatsHint term="activeDay" /></p>
    </div>

    {!hasQueue && <p className="mt-5 rounded-2xl border-2 border-dashed border-ink bg-muted/40 p-6 text-center text-sm text-muted-foreground">No reviewable terms yet. Curate a capture to start the queue.</p>}

    <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
      <div className="rounded-2xl border-2 border-ink bg-card p-5 shadow-hard">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">Queue</p>
            <h3 className="mt-1 text-xl font-black">{number(queue.eligible)} ready to review</h3>
          </div>
          <div className="flex items-center gap-1.5">
            <Sticker tone="cyan">{number(queue.reviewable)} reviewable</Sticker>
            <StatsHint term="reviewable" />
          </div>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
          <StatTile label="Never reviewed" value={number(queue.neverReviewed)} term="neverReviewed" hint="No saved review yet" />
          <StatTile label="In cooldown" value={number(queue.inCooldown)} term="cooldown" hint="Reviewed in the last 72h" />
          <StatTile label="Eligible" value={number(queue.eligible)} term="eligible" hint="Available right now" />
        </dl>
        <RecognitionBar health={value} />
      </div>

      <div className="rounded-2xl border-2 border-ink bg-card p-5 shadow-hard">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">Today</p>
            <h3 className="mt-1 text-xl font-black">{number(today)} / {number(goal)} reviews</h3>
          </div>
          <Badge className={value.pace.goalMet ? "bg-sticker-lime text-sticker-ink" : "bg-sticker-yellow text-sticker-ink"}>{value.pace.goalMet ? "Goal met" : `${fill}%`}</Badge>
        </div>
        <div className="mt-4 h-4 overflow-hidden rounded-full border-2 border-ink bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={goal} aria-valuenow={Math.min(today, goal)} aria-label="Reviews completed today against the daily goal">
          <div className={`h-full ${value.pace.goalMet ? "bg-sticker-lime" : "bg-sticker-yellow"}`} style={{ width: `${fill}%` }} />
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-4">
          <StatTile label="Average active day" value={`${value.pace.averagePerActiveDay}`} term="averageActiveDay" hint={`${number(value.pace.reviewsLast30Days)} reviews in 30 days`} />
          <StatTile label="New terms inflow" value={`${value.pace.inflowPerDay.last7Days}/day`} term="inflow" hint={`${value.pace.inflowPerDay.last30Days}/day over 30 days`} />
        </dl>
        <GoalEditor health={value} />
      </div>
    </div>

    <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
      <Panel title="How often a term comes back" eyebrow="Spacing">
        <dl className="mt-4 grid grid-cols-2 gap-4">
          <StatTile label="Median repeat interval" value={value.spacing.medianRepeatIntervalDays === null ? "—" : `${value.spacing.medianRepeatIntervalDays} days`} term="repeatInterval" hint="Between two reviews of the same term" />
          <StatTile label="First review after capture" value={value.spacing.medianFirstReviewLatencyHours === null ? "—" : `${value.spacing.medianFirstReviewLatencyHours}h`} term="firstReviewLatency" hint="Median wait before the first rating" />
          <StatTile label="Reviewed once only" value={number(value.spacing.termsReviewedOnce)} hint={value.spacing.neverRepeatedPercent === null ? "No reviewed terms yet" : `${value.spacing.neverRepeatedPercent}% of reviewed terms`} />
          <StatTile label="Reviewed 2× or more" value={number(value.spacing.termsReviewedTwiceOrMore)} hint="Terms that earned a second pass" />
        </dl>
        <p className="mt-4 rounded-xl border-2 border-dashed border-ink bg-muted/40 p-3 text-xs leading-snug text-muted-foreground">{value.spacing.neverRepeatedPercent === null ? "Repeat spacing appears once a term has been reviewed twice." : value.spacing.neverRepeatedPercent >= 50 ? "Half of reviewed terms have never come back. The queue is moving, but memory needs repeats." : "Most reviewed terms have earned a repeat. The spacing is doing its job."}</p>
      </Panel>

      <Panel title="Effort that repeats itself" eyebrow="Leakage">
        <dl className="mt-4 grid grid-cols-2 gap-4">
          <StatTile label="Same-day repeats" value={number(value.leakage.sameDayRepeats)} term="sameDayRepeats" hint={value.pace.reviewsTotal > 0 ? `${leakageRatio.toFixed(1)}% of ${value.pace.reviewsTotal.toLocaleString()} reviews` : "No reviews yet"} />
          <StatTile label="Same-sitting repeats" value={number(value.leakage.sameSittingRepeats)} term="sameSittingRepeats" hint="Same term within 45 minutes" />
          <StatTile label="Measured pace" value={value.leakage.medianSecondsPerReview === null ? "—" : `${value.leakage.medianSecondsPerReview}s`} term="measuredPace" hint="Median gap inside a sitting" />
        </dl>
        <p className="mt-4 rounded-xl border-2 border-ink bg-sticker-pink/25 p-3 text-xs leading-snug">A card answered in seconds is a recognition check, not a recall. Slow down on unknown and uncertain terms; speed is fine for known ones.</p>
      </Panel>
    </div>

    <ProjectionTable health={value} />

    <p className="mt-4 text-xs leading-snug text-muted-foreground">The goal is stored in your preferences. Captured terms enter the queue as soon as they are curated; deleting a capture updates every number here.</p>
  </section>;
}
