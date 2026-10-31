import { ArrowRight, FolderOpen, Stack } from "@phosphor-icons/react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { Link } from "react-router";
import { SakuraEmptySprig } from "@/components/brand/sakura-atmosphere";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { IconSticker, Sticker } from "@/components/ui/sticker";
import { UploadQueue } from "@/features/captures/upload-queue";
import { SessionEditDialog } from "@/features/sessions/session-edit-dialog";
import { SessionForm } from "@/features/sessions/session-form";
import { listSessions } from "@/features/sessions/session-api";
import { sessionSourceParts } from "@/features/sessions/session-display";
import { TONE_BG, type Tone } from "@/lib/tones";
import { formatDate } from "@/lib/utils";

const CARD_TONES: Tone[] = ["yellow", "pink", "lime", "cyan", "purple"];

export function SessionsPage() {
  const query = useInfiniteQuery({ queryKey: ["sessions"], queryFn: ({ pageParam }) => listSessions(pageParam ? { cursor: pageParam } : {}), initialPageParam: "", getNextPageParam: page => page.nextCursor ?? undefined });
  // Collapse flattened pages by id so a repeated row can never break React keys.
  const sessions = [...new Map((query.data?.pages.flatMap(page => page.sessions) ?? []).map(session => [session.id, session])).values()];
  const sentinel = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const element = sentinel.current;
    if (!element || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting) && query.hasNextPage && !query.isFetchingNextPage && !query.isFetchNextPageError) void query.fetchNextPage();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [query.hasNextPage, query.isFetchingNextPage, query.isFetchNextPageError, query.fetchNextPage]);

  return <main className="mx-auto w-full max-w-[1500px] overflow-x-clip px-4 py-10 md:px-8 md:py-16">
    <header className="flex flex-col gap-7 border-b-2 border-ink pb-9 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        <h1 className="mt-4 max-w-full text-[clamp(3rem,8vw,7rem)] font-black leading-[0.84] tracking-[-0.055em]">Sessions</h1>
        <p className="mt-5 max-w-2xl text-base leading-relaxed text-muted-foreground">Keep one episode, chapter, or reading session together. Your Inbox remains the cross-session curation queue.</p>
      </div>
      <div className="grid w-full grid-cols-1 gap-3 sm:flex sm:w-auto sm:flex-wrap"><UploadQueue label="Quick upload" /><SessionForm /></div>
    </header>

    {query.isPending ? <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">{[1, 2, 3].map(item => <Skeleton key={item} className="h-64 rounded-2xl border-2 border-ink/20" />)}</div>
      : query.isError && sessions.length === 0 ? <Alert className="mt-10">{query.error.message}</Alert>
        : sessions.length === 0 ? <section className="sakura-empty mt-12 grid min-h-80 place-items-center rounded-2xl border-2 border-dashed border-ink bg-muted/40 p-8 text-center"><SakuraEmptySprig /><div className="relative z-10"><IconSticker tone="lime" size="lg" className="mx-auto"><FolderOpen size={30} weight="bold" /></IconSticker><h2 className="mt-5 text-3xl font-black">No Sessions yet.</h2><p className="mt-2 text-muted-foreground">Create one for your next film, book, or conversation—or use Quick upload.</p></div></section>
          : <>
            <section className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
              {sessions.map((session, index) => {
                const tone = CARD_TONES[index % CARD_TONES.length];
                const stickerTone = CARD_TONES[(index + 1) % CARD_TONES.length];
                const source = sessionSourceParts(session);
                const heading = source.heading || `Untitled · ${formatDate(session.createdAt, { dateStyle: "medium" })}`;
                const meta = [source.sourceType, source.detail].filter(Boolean).join(" · ") || (source.synopsis ? "" : "No source details");
                return <article key={session.id} data-tone={tone} className={`session-card group relative flex min-h-64 min-w-0 flex-col justify-between rounded-2xl border-2 border-ink p-6 text-sticker-ink shadow-hard transition-transform hover:-translate-y-1 ${TONE_BG[tone]}`}>
                  <Sticker tone={stickerTone} className="session-capture-sticker absolute -top-3.5 right-5">{session.captureCount ?? 0} captures</Sticker>
                  <div className="min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span aria-hidden className="session-index">{String(index + 1).padStart(2, "0")}</span>
                        <IconSticker tone="ivory" size="sm" className="session-icon"><Stack size={20} weight="bold" /></IconSticker>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="session-capture-count">{session.captureCount ?? 0} captures</span>
                        <SessionEditDialog session={session} />
                      </div>
                    </div>
                    <Link to={`/sessions/${session.id}`} className="mt-10 block">
                      <h2 title={heading} className="line-clamp-2 break-words text-3xl font-black leading-none tracking-[-0.04em] [overflow-wrap:anywhere]">{heading}</h2>
                      <p className="mt-3 break-words font-mono text-xs uppercase tracking-wider opacity-80 [overflow-wrap:anywhere]">
                        {meta && <span className="line-clamp-2">{meta}</span>}
                        {source.synopsis && <span title={source.synopsis} className="mt-1.5 line-clamp-2 font-sans text-sm normal-case leading-snug tracking-normal">{source.synopsis}</span>}
                      </p>
                    </Link>
                  </div>
                  <div className="mt-8 flex items-end justify-between gap-3 border-t-2 border-current pt-4">
                    <span className="session-stats min-w-0 text-sm font-bold leading-relaxed">
                      <span className="session-stat">{session.inboxCount ?? 0} inbox</span>{" "}
                      <span className="session-stat">{session.inProgressCount ?? 0} in progress</span>{" "}
                      <span className="session-stat">{session.curatedCount ?? 0} curated</span>{" "}
                      <span className="session-stat">{session.archivedCount ?? 0} archived</span>
                    </span>
                    <Link to={`/sessions/${session.id}`} aria-label={`Open ${heading}`}><ArrowRight size={24} weight="bold" className="shrink-0 transition-transform group-hover:translate-x-1" /></Link>
                  </div>
                </article>;
              })}
            </section>
            <div ref={sentinel} aria-hidden className="h-px w-full" />
            {(query.hasNextPage || query.isFetchNextPageError || (query.isError && sessions.length > 0)) && <div className="mt-6 flex flex-col items-center gap-3 pt-4 md:mt-8">
              {(query.isFetchNextPageError || (query.isError && sessions.length > 0)) && <Alert>{query.error.message}</Alert>}
              {query.hasNextPage && <Button variant="secondary" className="w-full sm:w-auto" onClick={() => { if (!query.isFetchingNextPage) void query.fetchNextPage(); }} disabled={query.isFetchingNextPage}>{query.isFetchingNextPage ? "Loading…" : query.isFetchNextPageError || query.isError ? "Try again" : "Load more sessions"}</Button>}
            </div>}
          </>}
  </main>;
}
