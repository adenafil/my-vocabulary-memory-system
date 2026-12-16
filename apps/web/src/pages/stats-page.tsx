import { Download, Brain, TriangleExclamationPoint } from "lucide-react";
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
import { StatsDetail } from "@/features/stats/detail-section";
import { LearningSection } from "@/features/stats/learning-section";
import { ReadyPanel } from "@/features/stats/ready-panel";
import { StatsHint } from "@/features/stats/stats-hint";
import { ApiError } from "@/lib/api-client";
import { usePageTitle } from "@/lib/use-page-title";
import { formatDate } from "@/lib/utils";
import type { StatsOverview } from "@/types/api";

type StatsJourneyItem = StatsOverview["learned"][number];

/** How many words the default view previews before collapsing to "+N more". */
const JOURNEY_PREVIEW_LIMIT = 8;

function JourneyList({ items, emptyText, tone }: { items: StatsJourneyItem[]; emptyText: string; tone: "secondary" | "outline" }) {
  if (items.length === 0) return <p className="mt-3 text-sm text-muted-foreground">{emptyText}</p>;
  const preview = items.slice(0, JOURNEY_PREVIEW_LIMIT);
  const extra = items.length - preview.length;
  return <>
    <div className="mt-3 flex flex-wrap gap-2">
      {preview.map(item => <Link key={item.term.id} to={`/terms/${item.term.id}`}><Badge variant={tone} className="px-3 py-1.5">{item.term.canonicalForm}</Badge></Link>)}
      {extra > 0 ? <span className="self-center font-mono text-xs font-bold text-muted-foreground">+{extra} more</span> : null}
    </div>
  </>;
}

/** Words that need attention first (slipping), then words that just landed (learned). */
function AttentionSection({ journeys, isError, error }: { journeys: StatsOverview | undefined; isError: boolean; error: Error | null }) {
  if (!journeys) {
    return <section aria-label="Words to watch" className="mt-6">
      {isError && error
        ? <Alert>{error.message}</Alert>
        : <div className="space-y-6"><Skeleton className="h-28 rounded-2xl" /><Skeleton className="h-28 rounded-2xl" /></div>}
    </section>;
  }

  return <section aria-label="Words to watch" className="mt-6 rounded-2xl border-2 border-ink bg-card p-5 shadow-hard">
    <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.16em] text-muted-foreground">Words to watch</p>
    <div className="mt-4 grid gap-6 lg:grid-cols-2">
      <div>
        <h2 className="flex flex-wrap items-center gap-2 text-xl font-black"><TriangleExclamationPoint strokeWidth={2.25} /> Slipping <span className="font-mono text-xs font-bold uppercase text-muted-foreground">knew it, now unsure</span> <StatsHint term="slipping" /></h2>
        <JourneyList items={journeys.forgotten} emptyText="No slipping terms. Revisit any term to keep its contexts fresh." tone="outline" />
        {journeys.forgotten.length > 0 ? <Button asChild variant="secondary" size="sm" className="mt-4"><Link to="/review?recognition=familiar,uncertain,unknown">Review shaky terms</Link></Button> : null}
      </div>
      <div>
        <h2 className="flex flex-wrap items-center gap-2 text-xl font-black"><Brain strokeWidth={2.25} /> Learned <span className="font-mono text-xs font-bold uppercase text-muted-foreground">unknown → known</span> <StatsHint term="learned" /></h2>
        <JourneyList items={journeys.learned} emptyText="Nothing has travelled from unknown to known yet. That is normal." tone="secondary" />
      </div>
    </div>
  </section>;
}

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
      <p data-page-dek className="mt-4 max-w-[58ch] text-sm leading-relaxed text-muted-foreground sm:text-base">Progress, not pressure. A quiet mirror of your archive — what is ready, what is slipping, and how the week went.</p>
    </section>

    <LearningSection />

    <ReadyPanel />

    <AttentionSection journeys={journeys} isError={stats.isError} error={stats.error} />

    <ActivitySection />

    <StatsDetail />

    <footer className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t-2 border-border pt-5">
      <p className="text-sm text-muted-foreground">Your data — every session, capture, term, and encounter as one JSON file. Deleting a capture updates every number here.</p>
      <Button variant="secondary" size="sm" disabled={downloading || download.isPending} onClick={() => { setDownloading(true); download.mutate(); }}>
        <Download strokeWidth={2.25} aria-hidden className="mr-1.5 size-4" />
        {downloading || download.isPending ? "Preparing…" : "Export archive (JSON)"}
      </Button>
    </footer>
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
