import { ArrowRight, Compass, ImageSquare, TextAlignLeft } from "@phosphor-icons/react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { listExploreCaptures } from "@/features/captures/capture-api";
import { formatDate } from "@/lib/utils";

export function ExplorePage() {
  const [params, setParams] = useSearchParams();
  const sort = params.get("sort") === "oldest" ? "oldest" : "newest";
  const feed = useInfiniteQuery({ queryKey: ["explore", sort], queryFn: ({ pageParam }) => listExploreCaptures({ sort, ...(pageParam ? { cursor: pageParam } : {}) }), initialPageParam: "", getNextPageParam: page => page.nextCursor ?? undefined });
  const captures = feed.data?.pages.flatMap(page => page.captures) ?? [];

  return <main className="mx-auto w-full max-w-[900px] overflow-x-clip px-4 py-8 md:px-8 md:py-16">
    <header className="border-b-2 border-ink pb-8">
      <p className="flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-[0.16em] text-primary"><Compass weight="bold" /> Context archive / {captures.length} loaded</p>
      <h1 className="mt-3 text-[clamp(2.5rem,10vw,4.5rem)] font-black leading-[0.92] tracking-[-0.045em]">Meet the context again.</h1>
      <p className="mt-4 max-w-[58ch] text-sm leading-relaxed text-muted-foreground sm:text-base">Browse the moments behind your terms. Opening this feed never records a review or changes your recognition history.</p>
      <div className="mt-5 flex items-center gap-3"><label htmlFor="explore-sort" className="font-mono text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Order</label><Select value={sort} onValueChange={value => setParams(value === "newest" ? {} : { sort: value })}><SelectTrigger id="explore-sort" className="w-44"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="newest">Newest first</SelectItem><SelectItem value="oldest">Oldest first</SelectItem></SelectContent></Select></div>
    </header>

    <section className="mt-8 space-y-8" aria-label="Saved contexts">
      {feed.isPending && <div className="space-y-6">{[1, 2, 3].map(item => <Skeleton key={item} className="h-[28rem] border-2 border-ink" />)}</div>}
      {feed.isError && captures.length === 0 && <div className="space-y-4"><Alert>{feed.error.message}</Alert><Button variant="secondary" onClick={() => void feed.refetch()}>Try again</Button></div>}
      {!feed.isPending && !feed.isError && captures.length === 0 && <div className="grid min-h-72 place-items-center border-2 border-dashed border-ink p-8 text-center"><div><Compass size={48} weight="bold" className="mx-auto text-primary" /><h2 className="mt-4 text-2xl font-black">No curated moments yet.</h2><p className="mt-2 max-w-md text-sm text-muted-foreground">When you link terms to captures, they will appear here with their original context.</p><Button asChild variant="secondary" className="mt-5"><Link to="/inbox">Open inbox</Link></Button></div></div>}
      {captures.map(capture => <article key={capture.id} id={`explore-${capture.id}`} className="overflow-hidden border-2 border-ink bg-card shadow-hard">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-ink px-4 py-3"><div className="min-w-0"><p className="truncate font-mono text-[10px] font-bold uppercase tracking-wider text-primary">{[capture.sourceType, capture.sourceTitle, capture.sourceDetail].filter(Boolean).join(" · ") || capture.sessionName || "Saved context"}</p><p className="mt-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{formatDate(capture.encounteredAt ?? capture.uploadedAt, { dateStyle: "medium" })}</p></div><Badge variant="outline">{capture.encounters.length} term{capture.encounters.length === 1 ? "" : "s"}</Badge></div>
        {capture.kind === "text" ? <div className="border-b-2 border-ink bg-muted p-5 sm:p-8"><p className="flex items-center gap-2 font-mono text-[10px] font-bold uppercase tracking-wider text-primary"><TextAlignLeft weight="bold" /> Text capture</p><blockquote className="mt-4 whitespace-pre-wrap break-words text-lg font-medium leading-relaxed sm:text-xl">{capture.textContent}</blockquote></div> : capture.imageUrl ? <div className="border-b-2 border-ink bg-muted"><img src={capture.imageUrl} alt={capture.contextText || capture.originalFilename || "Saved screenshot context"} loading="lazy" className="max-h-[72vh] w-full object-contain" /></div> : <div className="grid aspect-[16/10] place-items-center border-b-2 border-ink bg-muted text-muted-foreground"><ImageSquare size={42} /><span className="ml-2">Image unavailable</span></div>}
        <div className="space-y-4 p-4 sm:p-6">
          {capture.contextText && <p className="border-l-2 border-primary pl-3 text-sm italic leading-relaxed text-muted-foreground">{capture.contextText}</p>}
          {capture.translation && <div><p className="font-mono text-[10px] font-bold uppercase tracking-wider text-primary">Translation</p><p className="mt-1 text-sm leading-relaxed">{capture.translation}</p></div>}
          {capture.personalNote && <div><p className="font-mono text-[10px] font-bold uppercase tracking-wider text-primary">Capture note</p><p className="mt-1 text-sm leading-relaxed text-muted-foreground">{capture.personalNote}</p></div>}
          <div className="divide-y-2 divide-border border-y-2 border-border">{capture.encounters.map(encounter => <section key={encounter.id} className="py-4 first:pt-4 last:pb-4">
            <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><Link to={`/terms/${encounter.term.id}`} className="break-words text-xl font-black underline decoration-primary decoration-2 underline-offset-4 hover:bg-primary hover:text-primary-foreground">{encounter.term.canonicalForm}</Link>{encounter.term.partOfSpeech && <Badge variant="secondary" className="ml-2">{encounter.term.partOfSpeech}</Badge>}</div><Badge variant="outline">{encounter.recognition ?? "not assessed"}</Badge></div>
            {encounter.surfaceForm && <p className="mt-2 font-bold">“{encounter.surfaceForm}”</p>}
            {encounter.meaningInContext && <div className="mt-3"><p className="font-mono text-[10px] font-bold uppercase tracking-wider text-primary">Meaning in this context</p><p className="mt-1 text-sm leading-relaxed">{encounter.meaningInContext}</p></div>}
            {encounter.term.generalNote && <div className="mt-3"><p className="font-mono text-[10px] font-bold uppercase tracking-wider text-primary">Term note</p><p className="mt-1 text-sm leading-relaxed text-muted-foreground">{encounter.term.generalNote}</p></div>}
            {encounter.note && <div className="mt-3"><p className="font-mono text-[10px] font-bold uppercase tracking-wider text-primary">Encounter note</p><p className="mt-1 text-sm leading-relaxed text-muted-foreground">{encounter.note}</p></div>}
          </section>)}</div>
          <div className="flex justify-end"><Button asChild variant="secondary" size="sm"><Link to={`/captures/${capture.id}?from=explore`}>Open capture <ArrowRight weight="bold" /></Link></Button></div>
        </div>
      </article>)}
      {(feed.hasNextPage || feed.isFetchNextPageError || (feed.isError && captures.length > 0)) && <div className="flex flex-col items-center gap-3">{(feed.isFetchNextPageError || (feed.isError && captures.length > 0)) && <Alert>{feed.error?.message ?? "Could not load more contexts."}</Alert>}{feed.hasNextPage && <Button variant="secondary" className="w-full sm:w-auto" disabled={feed.isFetchingNextPage} onClick={() => void feed.fetchNextPage()}>{feed.isFetchingNextPage ? "Loading…" : feed.isFetchNextPageError ? "Try again" : "Load more contexts"}</Button>}</div>}
    </section>
  </main>;
}
