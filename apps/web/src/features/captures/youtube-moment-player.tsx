import { ArrowClockwise, ArrowSquareOut, Play, Repeat, YoutubeLogo } from "@phosphor-icons/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { MarkdownText } from "@/components/ui/markdown-text";
import { Sticker } from "@/components/ui/sticker";
import { cn, formatSubtitleRange } from "@/lib/utils";
import { loadYouTubeIframeApi, type YouTubePlayer } from "./youtube-iframe-api";
import { youtubeMomentWatchUrl, type YouTubeMoment } from "./youtube-moment";

type PlayerStatus = "idle" | "loading" | "playing" | "paused" | "ended" | "error";

export type YouTubeMomentPlayerVariant = "card" | "stage";

type YouTubeMomentPlayerProps = {
  moment: YouTubeMoment;
  posterUrl?: string | null | undefined;
  title?: string | null | undefined;
  channel?: string | null | undefined;
  contextText?: string | null | undefined;
  /** Load the iframe immediately instead of waiting for the facade click. */
  autoActivate?: boolean | undefined;
  /** Dark, compact chrome for the capture stage instead of the standalone card. */
  variant?: YouTubeMomentPlayerVariant | undefined;
  /** Pause an active player without unmounting it, so the cue keeps its view. */
  paused?: boolean | undefined;
};

const SPEEDS = [0.75, 1] as const;
const BOUNDARY_COOLDOWN_MS = 450;

export function YouTubeMomentPlayer({
  moment,
  posterUrl,
  title,
  channel,
  contextText,
  autoActivate = false,
  variant = "card",
  paused = false,
}: YouTubeMomentPlayerProps) {
  const isStage = variant === "stage";
  const [activated, setActivated] = useState(autoActivate);
  const [reloadKey, setReloadKey] = useState(0);
  const [status, setStatus] = useState<PlayerStatus>(autoActivate ? "loading" : "idle");
  const [loop, setLoop] = useState(false);
  const [rate, setRate] = useState<number>(1);
  const [needsGesture, setNeedsGesture] = useState(false);
  const [apiUnavailable, setApiUnavailable] = useState(false);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const playerRef = useRef<YouTubePlayer | null>(null);
  const loopRef = useRef(loop);
  const rateRef = useRef(rate);
  const momentRef = useRef(moment);
  const pausedRef = useRef(paused);
  const startedRef = useRef(false);
  const boundaryAtRef = useRef(0);

  loopRef.current = loop;
  rateRef.current = rate;
  momentRef.current = moment;
  pausedRef.current = paused;

  const watchUrl = youtubeMomentWatchUrl(moment);
  const rangeLabel = formatSubtitleRange(moment.startMs, moment.endMs);

  const handleBoundary = useCallback(() => {
    const player = playerRef.current;
    if (!player) return false;
    const now = Date.now();
    if (now - boundaryAtRef.current < BOUNDARY_COOLDOWN_MS) return false;
    boundaryAtRef.current = now;

    // Pausing at the cue boundary (for example when OCR opens over the stage)
    // must not let a loop restart playback behind the dialog.
    if (pausedRef.current) {
      player.pauseVideo();
      setStatus("paused");
      return true;
    }

    if (loopRef.current) {
      player.seekTo(momentRef.current.startMs / 1_000, true);
      player.playVideo();
      setStatus("playing");
      return true;
    }

    player.pauseVideo();
    setStatus("ended");
    return false;
  }, []);

  useEffect(() => {
    if (!activated) return;
    const iframe = iframeRef.current;
    if (!iframe) return;

    let disposed = false;
    let player: YouTubePlayer | null = null;
    startedRef.current = false;

    const gestureTimer = window.setTimeout(() => {
      if (!disposed && !startedRef.current) setNeedsGesture(true);
    }, 3_500);

    void loadYouTubeIframeApi().then((api) => {
      if (disposed) return;
      player = new api.Player(iframe, {
        events: {
          onReady: (event) => {
            if (disposed) return;
            playerRef.current = event.target;
            event.target.setPlaybackRate(rateRef.current);
            event.target.seekTo(momentRef.current.startMs / 1_000, true);
            if (pausedRef.current) {
              event.target.pauseVideo();
              setStatus("paused");
            } else {
              event.target.playVideo();
            }
          },
          onStateChange: (event) => {
            if (disposed) return;
            if (event.data === api.PlayerState.PLAYING) {
              startedRef.current = true;
              setNeedsGesture(false);
              setStatus("playing");
              return;
            }
            if (event.data === api.PlayerState.PAUSED) {
              const current = playerRef.current;
              const atEnd = current !== null
                && current.getCurrentTime() * 1_000 >= momentRef.current.endMs - 150;
              if (atEnd) {
                handleBoundary();
              } else {
                setStatus("paused");
              }
              return;
            }
            if (event.data === api.PlayerState.ENDED) handleBoundary();
          },
          onError: () => {
            if (disposed) return;
            playerRef.current = null;
            setNeedsGesture(false);
            setStatus("error");
          },
        },
      });
      playerRef.current = player;
    }).catch(() => {
      if (disposed) return;
      // The iframe still plays from its start/end parameters; only the custom
      // looping and speed controls need the API.
      setApiUnavailable(true);
      setNeedsGesture(false);
    });

    return () => {
      disposed = true;
      window.clearTimeout(gestureTimer);
      playerRef.current = null;
      player?.destroy();
    };
  }, [activated, reloadKey, handleBoundary]);

  useEffect(() => {
    if (!paused) return;
    const player = playerRef.current;
    if (!player) return;
    player.pauseVideo();
    setStatus("paused");
  }, [paused]);

  useEffect(() => {
    if (status !== "playing") return;
    const interval = window.setInterval(() => {
      const player = playerRef.current;
      if (!player) return;
      if (player.getCurrentTime() * 1_000 >= momentRef.current.endMs - 120) handleBoundary();
    }, 250);
    return () => window.clearInterval(interval);
  }, [status, handleBoundary]);

  const activate = () => {
    setStatus("loading");
    setActivated(true);
  };

  const replay = () => {
    const player = playerRef.current;
    if (!player) {
      setNeedsGesture(false);
      setStatus("loading");
      setReloadKey(value => value + 1);
      setActivated(true);
      return;
    }
    player.setPlaybackRate(rateRef.current);
    player.seekTo(moment.startMs / 1_000, true);
    player.playVideo();
    setStatus("playing");
    setNeedsGesture(false);
  };

  const toggleLoop = () => {
    const next = !loop;
    setLoop(next);
    loopRef.current = next;
    if (next && status === "ended") replay();
  };

  const changeRate = (next: number) => {
    setRate(next);
    rateRef.current = next;
    playerRef.current?.setPlaybackRate(next);
  };

  const embedUrl = (() => {
    const params = new URLSearchParams({
      autoplay: "1",
      start: String(Math.floor(moment.startMs / 1_000)),
      end: String(Math.ceil(moment.endMs / 1_000)),
      playsinline: "1",
      enablejsapi: "1",
      rel: "0",
      modestbranding: "1",
      origin: window.location.origin,
    });
    return `https://www.youtube-nocookie.com/embed/${moment.videoId}?${params.toString()}`;
  })();

  return <div className={cn(
    "overflow-hidden rounded-2xl",
    isStage
      ? "border-2 border-white/30 bg-sticker-ink shadow-[6px_6px_0_rgba(255,255,255,0.08)]"
      : "border-2 border-ink bg-card shadow-hard",
  )}>
    <div className="relative aspect-video w-full overflow-hidden bg-sticker-ink">
      {activated
        ? <>
          {status === "error"
            ? <div role="alert" className="grid h-full place-items-center gap-3 px-6 text-center text-sticker-ivory">
              <YoutubeLogo size={40} weight="fill" />
              <div>
                <p className="font-bold">This video cannot play inside the app.</p>
                <p className="mt-1 text-sm text-sticker-ivory/75">It may be private, age-restricted, or set to disallow embedding.</p>
              </div>
              <Button asChild variant="ivory" size="sm"><a href={watchUrl} target="_blank" rel="noreferrer">Open on YouTube <ArrowSquareOut weight="bold" /></a></Button>
            </div>
            : <>
              <iframe
                key={reloadKey}
                ref={iframeRef}
                title={title ? `YouTube: ${title}` : "YouTube moment"}
                src={embedUrl}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                referrerPolicy="strict-origin-when-cross-origin"
                allowFullScreen
                className="absolute inset-0 h-full w-full border-0"
              />
              {status === "loading" && !needsGesture && (
                <div className="pointer-events-none absolute inset-0 grid place-items-center bg-sticker-ink/70 font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-sticker-ivory">Loading player…</div>
              )}
              {needsGesture && (
                <button type="button" onClick={replay} className="absolute inset-0 grid place-items-center bg-sticker-ink/55 text-sticker-ivory">
                  <span className="grid size-16 place-items-center rounded-full border-2 border-sticker-ink bg-sticker-yellow text-sticker-ink shadow-hard-lg"><Play size={28} weight="fill" /></span>
                  <span className="absolute left-1/2 top-[calc(50%+2.75rem)] -translate-x-1/2 whitespace-nowrap font-mono text-[10px] font-bold uppercase tracking-[0.14em]">Tap to play</span>
                </button>
              )}
              {status === "ended" && (
                <button type="button" onClick={replay} className="absolute inset-0 grid place-items-center bg-sticker-ink/55 text-sticker-ivory">
                  <span className="grid size-16 place-items-center rounded-full border-2 border-sticker-ink bg-sticker-yellow text-sticker-ink shadow-hard-lg"><ArrowClockwise size={26} weight="bold" /></span>
                  <span className="absolute left-1/2 top-[calc(50%+2.75rem)] -translate-x-1/2 whitespace-nowrap font-mono text-[10px] font-bold uppercase tracking-[0.14em]">Replay moment</span>
                </button>
              )}
            </>}
        </>
        : <>
          {posterUrl
            ? <img src={posterUrl} alt="" className="h-full w-full object-contain" />
            : <div className="grid h-full place-items-center text-sticker-ivory/70"><YoutubeLogo size={64} weight="fill" /></div>}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-sticker-ink/85 via-sticker-ink/10 to-transparent" />
          <div className="pointer-events-none absolute left-3 top-3"><Sticker tone="pink"><YoutubeLogo size={12} weight="fill" /> YouTube moment</Sticker></div>
          <button
            type="button"
            onClick={activate}
            aria-label={`Play this moment from ${rangeLabel}`}
            className="absolute inset-0 grid place-items-center text-sticker-ivory transition-colors hover:bg-sticker-ink/15"
          >
            <span className="grid size-16 place-items-center rounded-full border-2 border-sticker-ink bg-sticker-yellow text-sticker-ink shadow-hard-lg transition-transform hover:scale-105"><Play size={28} weight="fill" /></span>
          </button>
          <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex min-w-0 flex-wrap items-end justify-between gap-2 text-sticker-ivory">
            <p className="min-w-0 truncate text-sm font-bold">{title ?? "YouTube"}{channel ? <span className="font-normal text-sticker-ivory/70"> · {channel}</span> : null}</p>
            <span className="shrink-0 rounded-md border border-sticker-ivory/35 bg-sticker-ink/55 px-2 py-0.5 font-mono text-[10px] font-bold tracking-[0.08em]">{rangeLabel}</span>
          </div>
        </>}
    </div>

    <div className={cn(
      "flex flex-wrap items-center gap-2 px-3 py-3",
      isStage ? "border-t border-white/15 bg-black/25" : "border-t-2 border-ink bg-card",
    )}>
      <Button type="button" size="sm" variant={isStage ? "ghost" : "secondary"} className={isStage ? "border-white/30 text-white hover:border-white/50 hover:bg-white/10" : undefined} onClick={replay} disabled={!activated || status === "error"}>
        <ArrowClockwise weight="bold" /> Replay
      </Button>
      <Button type="button" size="sm" variant={loop ? "pink" : isStage ? "ghost" : "secondary"} className={isStage && !loop ? "border-white/30 text-white hover:border-white/50 hover:bg-white/10" : undefined} aria-pressed={loop} onClick={toggleLoop} disabled={!activated || status === "error" || apiUnavailable}>
        <Repeat weight="bold" /> {loop ? "Looping" : "Loop"}
      </Button>
      <div role="group" aria-label="Playback speed" className="flex items-center gap-1">
        {SPEEDS.map(value => <Button key={value} type="button" size="sm" variant={rate === value ? "cyan" : "ghost"} className={isStage && rate !== value ? "border-white/30 text-white hover:border-white/50 hover:bg-white/10" : undefined} aria-pressed={rate === value} onClick={() => changeRate(value)} disabled={!activated || status === "error" || apiUnavailable}>{value}×</Button>)}
      </div>
      <a href={watchUrl} target="_blank" rel="noreferrer" aria-label="Open on YouTube" className={cn("ml-auto inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.1em] underline decoration-2 underline-offset-4", isStage ? "text-sticker-ivory/75 hover:text-sticker-ivory" : "hover:text-foreground")}>
        <span className={isStage ? "hidden sm:inline" : undefined}>Open on YouTube</span>
        <ArrowSquareOut size={12} weight="bold" />
      </a>
    </div>

    {!isStage && contextText?.trim() && <div className="border-t-2 border-ink bg-sticker-ivory px-4 py-3 text-sticker-ink"><MarkdownText value={contextText} className="line-clamp-3 text-sm italic" /></div>}
  </div>;
}
