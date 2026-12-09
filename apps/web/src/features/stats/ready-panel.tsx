import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getStatsReviewHealth } from "@/features/terms/term-api";

const number = (value: number): string => value.toLocaleString();

/**
 * The one actionable panel on the default stats view: how many terms are
 * ready to review right now, today's goal progress, and the way into a
 * review session. The deeper queue breakdown lives in the detail disclosure.
 */
export function ReadyPanel() {
  const health = useQuery({ queryKey: ["stats-review-health"], queryFn: getStatsReviewHealth });

  if (health.isPending) return <section aria-label="Ready to review" className="mt-6"><Skeleton className="h-44 rounded-2xl" /></section>;
  if (health.isError) return <section aria-label="Ready to review" className="mt-6"><Alert>{health.error.message}</Alert></section>;

  const { queue, pace } = health.data;
  const hasQueue = queue.reviewable > 0;
  const fill = pace.goal > 0 ? Math.min(100, Math.round((pace.reviewsToday / pace.goal) * 100)) : 0;

  return <section aria-label="Ready to review" className="mt-6 rounded-2xl border-2 border-ink bg-card p-5 shadow-hard">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.16em] text-muted-foreground">Today</p>
        <h2 className="mt-1 text-2xl font-black">{number(queue.eligible)} ready to review</h2>
      </div>
      {hasQueue && <Badge className={pace.goalMet ? "bg-sticker-lime text-sticker-ink" : "bg-sticker-yellow text-sticker-ink"}>{pace.goalMet ? "Goal met" : `${fill}% of goal`}</Badge>}
    </div>

    {!hasQueue
      ? <p className="mt-3 max-w-[62ch] text-sm leading-relaxed text-muted-foreground">Nothing is waiting right now. Curate a capture and its term joins the queue.</p>
      : <>
        <div className="mt-4 h-4 overflow-hidden rounded-full border-2 border-ink bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={pace.goal} aria-valuenow={Math.min(pace.reviewsToday, pace.goal)} aria-label="Reviews completed today against the daily goal">
          <div className={`h-full ${pace.goalMet ? "bg-sticker-lime" : "bg-sticker-yellow"}`} style={{ width: `${fill}%` }} />
        </div>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          {number(pace.reviewsToday)} / {number(pace.goal)} reviews today
          {queue.neverReviewed > 0 ? <> · {number(queue.neverReviewed)} terms have never been reviewed yet</> : null}
          {pace.activeDaysLast30Days > 0 ? <> · reviewed on {pace.activeDaysLast30Days} of the last 30 days</> : null}.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button asChild><Link to="/review">Start a review session</Link></Button>
          <Link to="/settings" className="text-sm font-bold underline decoration-2 underline-offset-4 hover:text-primary">Adjust goal in Settings</Link>
        </div>
      </>}
  </section>;
}
