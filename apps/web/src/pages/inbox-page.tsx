import { ArrowRight, ImageSquare, Tray } from "@phosphor-icons/react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { listCaptures } from "@/features/captures/capture-api";
import { UploadQueue } from "@/features/captures/upload-queue";
import { formatDate } from "@/lib/utils";
import type { Capture, CaptureStatus } from "@/types/api";

const statuses: Array<{ value: CaptureStatus; label: string }> = [{ value: "inbox", label: "Inbox" }, { value: "in_progress", label: "In progress" }, { value: "curated", label: "Curated" }, { value: "archived", label: "Archived" }];

function CaptureCard({ capture, index }: { capture: Capture; index: number }) {
  return <Link to={`/captures/${capture.id}`} className={`group block border-t-2 border-ink pt-3 ${index % 7 === 0 ? "md:col-span-2" : ""}`}>
    <div className="relative aspect-[16/10] overflow-hidden border-2 border-ink bg-muted shadow-hard transition-[transform,box-shadow] group-hover:-translate-x-0.5 group-hover:-translate-y-0.5 group-hover:shadow-hard-lg">
      {capture.thumbnailUrl ? <img src={capture.thumbnailUrl} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]" /> : <div className="grid h-full place-items-center text-muted-foreground"><ImageSquare size={40} /></div>}
      <Badge variant="outline" className="absolute right-3 top-3">{capture.status.replace("_", " ")}</Badge>
    </div>
    <div className="flex items-start justify-between gap-4 py-4"><div className="min-w-0"><p className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">{formatDate(capture.uploadedAt)}</p><h2 className="mt-1 truncate text-base font-bold tracking-[-0.02em]">{capture.contextText || capture.originalFilename || "Uncurated encounter"}</h2></div><ArrowRight className="mt-4 shrink-0 transition-transform group-hover:translate-x-1" weight="bold" /></div>
  </Link>;
}

export function InboxPage() {
  const [params, setParams] = useSearchParams();
  const rawStatus = params.get("status");
  const status: CaptureStatus = statuses.some(item => item.value === rawStatus) ? rawStatus as CaptureStatus : "inbox";
  const captures = useInfiniteQuery({ queryKey: ["captures", status], queryFn: ({ pageParam }) => listCaptures({ status, ...(pageParam ? { cursor: pageParam } : {}) }), initialPageParam: "", getNextPageParam: page => page.nextCursor ?? undefined });
  const items = captures.data?.pages.flatMap(page => page.captures) ?? [];

  return <main className="mx-auto w-full max-w-[1480px] px-4 py-10 md:px-8 md:py-16 xl:px-14">
    <section className="flex flex-col items-start justify-between gap-8 border-b-2 border-ink pb-9 md:flex-row md:items-end">
      <div><p className="font-mono text-xs font-bold uppercase tracking-[0.16em] text-primary">Capture inbox / {String(items.length).padStart(2, "0")}</p><h1 className="mt-3 max-w-[11ch] text-[clamp(3rem,7vw,6rem)] font-black leading-[0.9] tracking-[-0.04em]">Words arrive with baggage.</h1><p className="mt-6 max-w-[58ch] text-base leading-relaxed text-muted-foreground">Keep the screenshot first. Return when you have the attention to record why the language mattered.</p></div>
      <UploadQueue />
    </section>
    <div className="flex items-center justify-between gap-4 py-7">
      <Tabs value={status} onValueChange={value => setParams(value === "inbox" ? {} : { status: value })}><TabsList className="max-w-[calc(100vw-2rem)] overflow-x-auto">{statuses.map(item => <TabsTrigger key={item.value} value={item.value}>{item.label}</TabsTrigger>)}</TabsList></Tabs>
    </div>
    {captures.isPending && <div className="grid gap-7 sm:grid-cols-2 lg:grid-cols-3"><Skeleton className="aspect-[16/10] border-2 border-ink" /><Skeleton className="aspect-[16/10] border-2 border-ink" /><Skeleton className="aspect-[16/10] border-2 border-ink" /></div>}
    {captures.isError && <Alert>{captures.error.message}</Alert>}
    {!captures.isPending && !captures.isError && items.length === 0 && <section className="paper-grid grid min-h-80 place-items-center border-2 border-dashed border-ink p-8 text-center"><div><Tray size={48} weight="bold" className="mx-auto text-primary" /><h2 className="mt-5 text-2xl font-black tracking-tight">Nothing waiting here.</h2><p className="mt-2 text-muted-foreground">Add a screenshot and let it wait without pressure.</p></div></section>}
    {items.length > 0 && <section className="grid gap-x-7 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">{items.map((capture, index) => <CaptureCard key={capture.id} capture={capture} index={index} />)}</section>}
    {captures.hasNextPage && <div className="mt-14 flex justify-center"><Button variant="secondary" onClick={() => void captures.fetchNextPage()} disabled={captures.isFetchingNextPage}>{captures.isFetchingNextPage ? "Loading…" : "Load more encounters"}</Button></div>}
  </main>;
}
