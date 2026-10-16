import { ChartBar, DownloadSimple, Eye, Brain, Warning } from "@phosphor-icons/react";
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
import { ApiError } from "@/lib/api-client";
import { formatDate } from "@/lib/utils";

function StatCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return <div className="border-2 border-ink bg-card p-5 shadow-hard"><p className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-primary">{label}</p><p className="mt-2 text-4xl font-black tracking-[-0.03em]">{value}</p>{hint && <p className="mt-2 text-sm text-muted-foreground">{hint}</p>}</div>;
}

export function StatsPage() {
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

  if (stats.isPending) return <main className="mx-auto w-full max-w-[1500px] px-4 py-8 md:px-8 md:py-16"><div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">{[1, 2, 3, 4].map(item => <Skeleton key={item} className="h-36 border-2 border-ink" />)}</div></main>;
  if (stats.isError) return <main className="mx-auto max-w-3xl p-8"><Alert>{stats.error.message}</Alert></main>;

  const value = stats.data;
  return <main className="mx-auto w-full max-w-[1500px] overflow-x-clip px-4 py-8 md:px-8 md:py-16">
    <section className="border-b-2 border-ink pb-8 md:pb-9">
      <p className="font-mono text-xs font-bold uppercase tracking-[0.16em] text-primary">Personal statistics</p>
      <h1 className="mt-3 text-[clamp(2.5rem,10vw,3.75rem)] font-black leading-[0.92] tracking-[-0.04em] md:text-[clamp(3rem,7vw,6rem)] md:leading-[0.9]">Progress, not pressure.</h1>
      <p className="mt-4 max-w-[58ch] text-sm leading-relaxed text-muted-foreground sm:text-base">Computed from your captures, encounters, and rated recognition. Unrated encounters never count as unknown.</p>
    </section>

    <section className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard label="Captures" value={String(value.captures.total)} hint={`Inbox ${value.captures.byStatus.inbox} · In progress ${value.captures.byStatus.in_progress} · Curated ${value.captures.byStatus.curated} · Archived ${value.captures.byStatus.archived}`} />
      <StatCard label="Unique terms" value={String(value.terms.total)} />
      <StatCard label="Encounters" value={String(value.encounters.total)} />
      <StatCard label="Seen 2× / 3×+" value={`${value.repeatedTerms.twice} / ${value.repeatedTerms.thriceOrMore}`} hint={`${value.distinctSources.titles} source titles · ${value.distinctSources.types} source types`} />
    </section>

    <ActivitySection />

    <section className="mt-10 grid grid-cols-1 gap-8 lg:grid-cols-2">
      <div>
        <h2 className="flex items-center gap-2 text-2xl font-black"><Eye weight="bold" /> Most frequent</h2>
        {value.mostFrequent.length === 0 ? <p className="mt-4 text-sm text-muted-foreground">No encounters yet.</p>
          : <div className="mt-4 divide-y-2 divide-border border-y-2 border-border">{value.mostFrequent.map(item => <Link key={item.term.id} to={`/terms/${item.term.id}`} className="flex items-center justify-between gap-4 py-4 hover:bg-secondary/40">
            <div className="min-w-0"><div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1"><p className="min-w-0 break-words line-clamp-2 font-bold">{item.term.canonicalForm}</p><Badge variant={item.term.partOfSpeech ? "secondary" : "outline"}>{item.term.partOfSpeech || "Unspecified"}</Badge></div><p className="mt-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Last {item.lastSeen ? formatDate(item.lastSeen, { dateStyle: "medium" }) : "—"}</p></div>
            <Badge className="shrink-0">{item.encounterCount}×</Badge>
          </Link>)}</div>}
      </div>
      <div className="space-y-8">
        <div>
          <h2 className="flex items-center gap-2 text-2xl font-black"><Brain weight="bold" /> Learned <span className="font-mono text-xs font-bold uppercase text-muted-foreground">unknown → known</span></h2>
          {value.learned.length === 0 ? <p className="mt-4 text-sm text-muted-foreground">Nothing has travelled from unknown to known yet. That is normal.</p>
            : <div className="mt-4 flex flex-wrap gap-2">{value.learned.map(item => <Link key={item.term.id} to={`/terms/${item.term.id}`}><Badge variant="secondary" className="px-3 py-1.5">{item.term.canonicalForm}</Badge></Link>)}</div>}
        </div>
        <div>
          <h2 className="flex items-center gap-2 text-2xl font-black"><Warning weight="bold" /> Slipping <span className="font-mono text-xs font-bold uppercase text-muted-foreground">knew it, now unsure</span></h2>
          {value.forgotten.length === 0 ? <p className="mt-4 text-sm text-muted-foreground">No slipping terms. Revisit any term to keep its contexts fresh.</p>
            : <><div className="mt-4 flex flex-wrap gap-2">{value.forgotten.map(item => <Link key={item.term.id} to={`/terms/${item.term.id}`}><Badge variant="outline" className="px-3 py-1.5">{item.term.canonicalForm}</Badge></Link>)}</div><Button asChild variant="secondary" size="sm" className="mt-4"><Link to="/review?recognition=familiar,uncertain,unknown">Review shaky terms</Link></Button></>}
        </div>
        <div className="flex items-center gap-2 border-2 border-dashed border-ink p-4 text-sm text-muted-foreground"><ChartBar weight="bold" className="shrink-0" /> Deleting a capture updates every number here automatically.</div>
        <div className="border-2 border-ink bg-card p-5 shadow-hard">
          <h2 className="flex items-center gap-2 text-2xl font-black"><DownloadSimple weight="bold" /> Your data</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Download every session, capture record, term, and encounter as one JSON file. Image bytes stay in private R2; the file references them by object key.</p>
          <Button className="mt-4 w-full sm:w-auto" disabled={downloading || download.isPending} onClick={() => { setDownloading(true); download.mutate(); }}>{downloading || download.isPending ? "Preparing…" : "Export archive (JSON)"}</Button>
        </div>
      </div>
    </section>
  </main>;
}
