import { ChartBar, DownloadSimple, Brain, Warning } from "@phosphor-icons/react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getStatsOverview } from "@/features/terms/term-api";
import { ActivitySection } from "@/features/stats/activity-section";
import { LearningSection } from "@/features/stats/learning-section";
import { ReviewHealthSection } from "@/features/stats/review-health-section";
import { StatsHint } from "@/features/stats/stats-hint";
import { ApiError } from "@/lib/api-client";
import { usePageTitle } from "@/lib/use-page-title";
import { formatDate } from "@/lib/utils";

export function StatsPage() {
  usePageTitle("The Almanac");
  const stats = useQuery({ queryKey: ["stats-overview"], queryFn: getStatsOverview });
  const [downloading, setDownloading] = useState(false);
  const download = useMutation({
    mutationFn: async () => {
      const response = await fetch("/api/v1/export", { credentials: "include" });
      if (!response.ok) throw new ApiError(response.status, "EXPORT_FAILED", "The export could not be completed.");
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = response.headers.get("content-disposition")?.match(/filename="([^"]+)"/)?.[1] ?? "wordkeep-export.json";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    },
    onSuccess: () => toast.success("Archive downloaded."),
    onError: (error) => toast.error(error instanceof Error ? error.message : "The export could not be completed."),
    onSettled: () => setDownloading(false),
  });

  const journeys = stats.data;

  return <main data-page="stats" className="mx-auto w-full max-w-[1500px] overflow-x-clip px-4 py-8 md:px-8 md:py-16">
    <section data-page-header className="border-b-2 border-ink pb-8 md:pb-9">
      <div className="broadsheet-page-meta">
        <p className="broadsheet-kicker">Section C · The almanac</p>
        <p className="broadsheet-page-date">{formatDate(new Date().toISOString(), { dateStyle: "long" })} · Page C1</p>
      </div>
      <h1 className="mt-4 text-[clamp(2.5rem,10vw,3.75rem)] font-black leading-[0.92] tracking-[-0.04em] md:text-[clamp(3rem,7vw,6rem)] md:leading-[0.9]">The Almanac</h1>
      <p data-page-dek className="mt-4 max-w-[58ch] text-sm leading-relaxed text-muted-foreground sm:text-base">Progress, not pressure. Computed from your captures, encounters, and recognition. Every encounter carries a rating; skipped ratings are stored as unknown.</p>
    </section>

    <ActivitySection />

    <LearningSection />

    <ReviewHealthSection />

    <section className="mt-10 grid grid-cols-1 gap-8 lg:grid-cols-2">
      <div className="space-y-8">
        {!journeys
          ? stats.isError
            ? <Alert>{stats.error.message}</Alert>
            : <div className="space-y-8"><Skeleton className="h-28 rounded-2xl" /><Skeleton className="h-28 rounded-2xl" /></div>
          : <>
            <div>
              <h2 className="flex flex-wrap items-center gap-2 text-2xl font-black"><Brain weight="bold" /> Learned <span className="font-mono text-xs font-bold uppercase text-muted-foreground">unknown → known</span> <StatsHint term="learned" /></h2>
              {journeys.learned.length === 0 ? <p className="mt-4 text-sm text-muted-foreground">Nothing has travelled from unknown to known yet. That is normal.</p>
                : <div className="mt-4 flex flex-wrap gap-2">{journeys.learned.map(item => <Link key={item.term.id} to={`/terms/${item.term.id}`}><Badge variant="secondary" className="px-3 py-1.5">{item.term.canonicalForm}</Badge></Link>)}</div>}
            </div>
            <div>
              <h2 className="flex flex-wrap items-center gap-2 text-2xl font-black"><Warning weight="bold" /> Slipping <span className="font-mono text-xs font-bold uppercase text-muted-foreground">knew it, now unsure</span> <StatsHint term="slipping" /></h2>
              {journeys.forgotten.length === 0 ? <p className="mt-4 text-sm text-muted-foreground">No slipping terms. Revisit any term to keep its contexts fresh.</p>
                : <><div className="mt-4 flex flex-wrap gap-2">{journeys.forgotten.map(item => <Link key={item.term.id} to={`/terms/${item.term.id}`}><Badge variant="outline" className="px-3 py-1.5">{item.term.canonicalForm}</Badge></Link>)}</div><Button asChild variant="secondary" size="sm" className="mt-4"><Link to="/review?recognition=familiar,uncertain,unknown">Review shaky terms</Link></Button></>}
            </div>
          </>}
      </div>
      <div className="space-y-8">
        <div className="flex items-center gap-2 rounded-2xl border-2 border-dashed border-ink bg-muted/40 p-4 text-sm text-muted-foreground"><ChartBar weight="bold" className="shrink-0" /> Deleting a capture updates every number here automatically.</div>
        <div className="rounded-2xl border-2 border-ink bg-card p-5 shadow-hard">
          <h2 className="flex items-center gap-2 text-2xl font-black"><DownloadSimple weight="bold" /> Your data</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Download every session, capture record, term, and encounter as one JSON file. Image bytes stay in private object storage; the file references them by object key.</p>
          <Button className="mt-4 w-full sm:w-auto" disabled={downloading || download.isPending} onClick={() => { setDownloading(true); download.mutate(); }}>{downloading || download.isPending ? "Preparing…" : "Export archive (JSON)"}</Button>
        </div>
      </div>
    </section>
    <nav className="broadsheet-more" aria-label="More in Stats">
      <p className="broadsheet-kicker">More in Stats</p>
      <div>
        <Link to="/review">Review <span aria-hidden>→</span></Link>
        <Link to="/terms">The lexicon <span aria-hidden>→</span></Link>
        <Link to="/sessions">Sessions <span aria-hidden>→</span></Link>
      </div>
    </nav>
  </main>;
}
