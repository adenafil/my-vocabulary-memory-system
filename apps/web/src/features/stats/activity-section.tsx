import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getStatsActivity } from "@/features/terms/term-api";
import { formatDate } from "@/lib/utils";

type Range = 7 | 30;

export function ActivitySection() {
  const [days, setDays] = useState<Range>(30);
  const activity = useQuery({ queryKey: ["stats-activity", days], queryFn: () => getStatsActivity(days) });

  return <section aria-label="Recent activity" className="mt-10 border-2 border-ink bg-card p-5 shadow-hard">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h2 className="text-2xl font-black">Recent activity</h2>
        <p className="mt-1 max-w-xl text-sm text-muted-foreground">A quiet record of uploads, curation, and new encounters. Quiet days are normal.</p>
      </div>
      <div className="flex gap-1 border-2 border-ink bg-background p-1" role="group" aria-label="Activity range">
        {([7, 30] as Range[]).map((range) => <Button key={range} variant={days === range ? "default" : "ghost"} size="sm" onClick={() => setDays(range)} aria-pressed={days === range}>{range}d</Button>)}
      </div>
    </div>

    {activity.isPending ? <Skeleton className="mt-5 h-40" />
      : activity.isError ? <Alert className="mt-5">{activity.error.message}</Alert>
        : activity.data.totals.uploads === 0 && activity.data.totals.curated === 0 && activity.data.totals.encounters === 0
          ? <p className="mt-5 border-2 border-dashed border-ink p-6 text-center text-sm text-muted-foreground">No activity in the last {days} days. Uploads, curation, and new encounters will appear here.</p>
          : <>
            <dl className="mt-5 grid gap-3 sm:grid-cols-3">
              <div className="border-2 border-ink bg-background p-4"><dt className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-primary">Uploads</dt><dd className="mt-1 text-3xl font-black">{activity.data.totals.uploads}</dd></div>
              <div className="border-2 border-ink bg-background p-4"><dt className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-primary">Curated</dt><dd className="mt-1 text-3xl font-black">{activity.data.totals.curated}</dd></div>
              <div className="border-2 border-ink bg-background p-4"><dt className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-primary">New encounters</dt><dd className="mt-1 text-3xl font-black">{activity.data.totals.encounters}</dd></div>
            </dl>
            <ol className="mt-5 divide-y-2 divide-border border-y-2 border-border">
              {[...activity.data.buckets].reverse().map((bucket) => {
                const total = bucket.uploads + bucket.curated + bucket.encounters;
                const max = Math.max(1, ...activity.data.buckets.map((item) => item.uploads + item.curated + item.encounters));
                return <li key={bucket.date} className="py-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="font-mono text-[11px] font-bold uppercase tracking-wider">{formatDate(bucket.date, { day: "numeric", month: "short" })}</p>
                    <p className="text-sm text-muted-foreground">{bucket.uploads} uploads · {bucket.curated} curated · {bucket.encounters} encounters</p>
                  </div>
                  <div className="mt-2 h-2 border border-ink bg-background" role="presentation">
                    <div className="h-full bg-primary" style={{ width: `${Math.round((total / max) * 100)}%` }} />
                  </div>
                </li>;
              })}
            </ol>
          </>}
  </section>;
}
