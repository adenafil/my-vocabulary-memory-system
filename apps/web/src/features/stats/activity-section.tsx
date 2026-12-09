import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ActivityHeatmap } from "@/features/stats/activity-heatmap";
import { StatsHint } from "@/features/stats/stats-hint";
import { getStatsActivity } from "@/features/terms/term-api";

type ActivityDays = 30 | 365;

const PRESETS: Array<{ days: ActivityDays; label: string }> = [
  { days: 30, label: "30d" },
  { days: 365, label: "1y" },
];

function rangePhrase(days: ActivityDays): string {
  return days === 365 ? "in the last 12 months" : "in the last 30 days";
}

export function ActivitySection() {
  const [days, setDays] = useState<ActivityDays>(365);

  const activity = useQuery({ queryKey: ["stats-activity", { days }], queryFn: () => getStatsActivity({ days }) });

  const phrase = rangePhrase(days);
  const data = activity.data;
  const total = data
    ? data.totals.captures + data.totals.curated + data.totals.terms + data.totals.encounters + data.totals.reviews
    : 0;

  return <section aria-label="Recent activity" className="mt-6 rounded-2xl border-2 border-ink bg-card p-5 shadow-hard">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h2 className="flex flex-wrap items-center gap-2 text-2xl font-black">Recent activity <StatsHint term="heatmap" /></h2>
        <p className="mt-1 max-w-xl text-sm text-muted-foreground">A quiet record of captures, curation, new terms, encounters, and reviews. Quiet days are normal. Tap a day for its breakdown.</p>
      </div>
      <div className="flex gap-1 rounded-full border-2 border-ink bg-background p-1 shadow-hard-sm" role="group" aria-label="Activity range">
        {PRESETS.map((preset) => {
          const active = days === preset.days;
          return <Button key={preset.days} variant={active ? "default" : "ghost"} size="sm" className="rounded-full" onClick={() => setDays(preset.days)} aria-pressed={active}>{preset.label}</Button>;
        })}
      </div>
    </div>

    {activity.isPending ? <Skeleton className="mt-5 h-40 rounded-2xl" />
      : activity.isError ? <Alert className="mt-5">{activity.error.message}</Alert>
        : !data ? <Skeleton className="mt-5 h-40 rounded-2xl" />
          : total === 0
            ? <p className="mt-5 rounded-2xl border-2 border-dashed border-ink bg-muted/40 p-6 text-center text-sm text-muted-foreground">No activity {phrase}. Captures, curation, new terms, encounters, and reviews will appear here.</p>
            : <>
              <p className="mt-5 font-mono text-[0.6875rem] font-bold uppercase tracking-[0.16em]">{total.toLocaleString()} recorded events {phrase}</p>
              <div className="mt-5"><ActivityHeatmap buckets={data.buckets} days={data.days} rangeKey={`${data.startDate}:${data.endDate}`} /></div>
            </>}
  </section>;
}
