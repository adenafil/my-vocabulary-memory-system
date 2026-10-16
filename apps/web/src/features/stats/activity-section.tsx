import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ActivityHeatmap } from "@/features/stats/activity-heatmap";
import { getStatsActivity } from "@/features/terms/term-api";

type Range = 7 | 30 | 365;

const RANGES: Array<{ value: Range; label: string; name: string }> = [
  { value: 7, label: "7d", name: "7 days" },
  { value: 30, label: "30d", name: "30 days" },
  { value: 365, label: "1y", name: "year" },
];

export function ActivitySection() {
  const [days, setDays] = useState<Range>(365);
  const activity = useQuery({ queryKey: ["stats-activity", days], queryFn: () => getStatsActivity(days) });
  const rangeName = RANGES.find((range) => range.value === days)?.name ?? `${days} days`;

  return <section aria-label="Recent activity" className="mt-10 rounded-2xl border-2 border-ink bg-card p-5 shadow-hard">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h2 className="text-2xl font-black">Recent activity</h2>
        <p className="mt-1 max-w-xl text-sm text-muted-foreground">A quiet record of captures, curation, new terms, encounters, and reviews. Quiet days are normal.</p>
      </div>
      <div className="flex gap-1 rounded-full border-2 border-ink bg-background p-1 shadow-hard-sm" role="group" aria-label="Activity range">
        {RANGES.map((range) => <Button key={range.value} variant={days === range.value ? "default" : "ghost"} size="sm" className="rounded-full" onClick={() => setDays(range.value)} aria-pressed={days === range.value}>{range.label}</Button>)}
      </div>
    </div>

    {activity.isPending ? <Skeleton className="mt-5 h-40 rounded-2xl" />
      : activity.isError ? <Alert className="mt-5">{activity.error.message}</Alert>
        : activity.data.totals.captures === 0 && activity.data.totals.curated === 0 && activity.data.totals.terms === 0 && activity.data.totals.encounters === 0 && activity.data.totals.reviews === 0
          ? <p className="mt-5 rounded-2xl border-2 border-dashed border-ink bg-muted/40 p-6 text-center text-sm text-muted-foreground">No activity in the last {rangeName}. Captures, curation, new terms, encounters, and reviews will appear here.</p>
          : <>
            <p className="mt-5 font-mono text-[11px] font-bold uppercase tracking-[0.16em]">{activity.data.totals.captures + activity.data.totals.curated + activity.data.totals.terms + activity.data.totals.encounters + activity.data.totals.reviews} recorded events in the last {rangeName}</p>
            <dl className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
              <div className="rounded-xl border-2 border-ink bg-sticker-yellow p-4 text-sticker-ink shadow-hard-sm"><dt className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-sticker-ink/80">Captures</dt><dd className="mt-1 text-3xl font-black">{activity.data.totals.captures}</dd></div>
              <div className="rounded-xl border-2 border-ink bg-sticker-lime p-4 text-sticker-ink shadow-hard-sm"><dt className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-sticker-ink/80">Curated</dt><dd className="mt-1 text-3xl font-black">{activity.data.totals.curated}</dd></div>
              <div className="rounded-xl border-2 border-ink bg-sticker-purple p-4 text-sticker-ink shadow-hard-sm"><dt className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-sticker-ink/80">New terms</dt><dd className="mt-1 text-3xl font-black">{activity.data.totals.terms}</dd></div>
              <div className="rounded-xl border-2 border-ink bg-sticker-cyan p-4 text-sticker-ink shadow-hard-sm"><dt className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-sticker-ink/80">New encounters</dt><dd className="mt-1 text-3xl font-black">{activity.data.totals.encounters}</dd></div>
              <div className="rounded-xl border-2 border-ink bg-sticker-pink p-4 text-sticker-ink shadow-hard-sm"><dt className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-sticker-ink/80">Reviews</dt><dd className="mt-1 text-3xl font-black">{activity.data.totals.reviews}</dd></div>
            </dl>
            <div className="mt-5"><ActivityHeatmap buckets={activity.data.buckets} days={activity.data.days} /></div>
          </>}
  </section>;
}
