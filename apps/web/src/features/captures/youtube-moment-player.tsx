import { ArrowClockwise, ArrowSquareOut, Pause, Play, Repeat, SpeakerHigh, SpeakerSlash, YoutubeLogo } from "@phosphor-icons/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { MarkdownText } from "@/components/ui/markdown-text";
import { Sticker } from "@/components/ui/sticker";
import { cn, formatSubtitleRange } from "@/lib/utils";
import { loadYouTubeIframeApi, type YouTubePlaybackOptions, type YouTubePlayer } from "./youtube-iframe-api";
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
  /**
   * Resume playback when `paused` turns false again. The capture stage pauses
   * for OCR and should stay paused until the reader asks for playback; a
   * pooled preview is expected to resume when its card becomes active.
   */
  resumeOnActivate?: boolean | undefined;
  /**
   * Compact hover preview for a card. The preview asks for sound, fills its
   * parent, hides the control rail, and loops the cue until the card changes.
   * Browsers that block unmuted autoplay show the tap-to-play affordance.
   */
  preview?: boolean | undefined;
  /** Sound state for a preview. Ignored outside preview mode. */
  soundOn?: boolean | undefined;
  /** Lets the preview hand its sound toggle back to the card. */
  onSoundChange?: ((soundOn: boolean) => void) | undefined;
  /** How the loading poster fills the frame. YouTube thumbnails crop well. */
  posterFit?: "contain" | "cover" | undefined;
  /**
   * A second poster to try when `posterUrl` fails. YouTube has no HD still for
   * every video, so a large cover steps down to the medium one.
   */
  posterFallbackUrl?: string | null | undefined;
};

const SPEEDS = [0.75, 1] as const;
const BOUNDARY_COOLDOWN_MS = 450;
/** A seek on the already-loaded video settles well inside this window. */
const SAME_VIDEO_SEEK_GUARD_MS = 900;
/** A different video needs to fetch metadata, buffer, and start. */
const VIDEO_LOAD_GUARD_MS = 5_000;
/** Give the browser a moment to report playback before offering a tap. */
const GESTURE_GRACE_MS = 3_500;
/** Wait for YouTube to settle after the page becomes visible again. */
const VISIBILITY_SETTLE_MS = 600;
const BACKGROUND_TOAST_ID = "youtube-background-playback";
const LOOP_HINT_STORAGE_KEY = "wordkeep-youtube-loop-hint";
/** Do not flash a loading badge for a seek that settles quickly. */
const LOADING_BADGE_DELAY_MS = 500;

function hasSeenLoopHint(): boolean {
  try {
    return window.localStorage.getItem(LOOP_HINT_STORAGE_KEY) === "1";
  } catch {
    // Blocked storage means the hint is shown again rather than hidden.
    return false;
  }
}

function markLoopHintSeen(): void {
  try {
    window.localStorage.setItem(LOOP_HINT_STORAGE_KEY, "1");
  } catch {
    // The hint still works for this page view when storage is blocked.
  }
}

function buildEmbedUrl(moment: YouTubeMoment, muted = false, loop = false, autoplay = true, embedOwnsCueEnd = false): string {
  const params = new URLSearchParams({
    autoplay: autoplay ? "1" : "0",
    start: String(Math.floor(moment.startMs / 1_000)),
    // The JS API path owns the cue boundary. An `end` in the iframe URL keeps
    // applying after a later `seekTo`, so a reused player would stop the next
    // cue of the same video at the previous cue's end and loop it early. Only
    // the no-API fallback asks the embed itself to stop at the cue end.
    ...(embedOwnsCueEnd ? { end: String(Math.ceil(moment.endMs / 1_000)) } : {}),
    playsinline: "1",
    enablejsapi: "1",
    // The embed is cross-origin, so its native chrome cannot be styled away.
    // Hide the whole bar and let the player rail below own playback; otherwise
    // hovering a selected moment brings back volume, captions, settings,
    // fullscreen, and share on top of the cue.
    controls: "0",
    fs: "0",
    disablekb: "1",
    iv_load_policy: "3",
    rel: "0",
    modestbranding: "1",
    origin: window.location.origin,
  });
  // A hover has no user gesture behind it. Unmuted autoplay may be blocked;
  // muted autoplay is always allowed and the player unmutes through the API.
  if (muted) params.set("mute", "1");
  // The no-API fallback has no boundary automation, so ask YouTube itself to
  // repeat the video. The JS API path loops the cue in `handleBoundary`.
  if (loop) {
    params.set("loop", "1");
    params.set("playlist", moment.videoId);
  }
  return `https://www.youtube-nocookie.com/embed/${moment.videoId}?${params.toString()}`;
}

function playbackOptions(moment: YouTubeMoment): YouTubePlaybackOptions {
  // No endSeconds: a load-installed end also survives later seeks, so a reused
  // player would keep cutting a later cue at the previous cue's end.
  // `handleBoundary` owns the cue end; the no-API fallback gets its end from
  // the embed URL instead.
  return {
    videoId: moment.videoId,
    startSeconds: moment.startMs / 1_000,
  };
}

export function YouTubeMomentPlayer({
  moment,
  posterUrl,
  title,
  channel,
  contextText,
  autoActivate = false,
  variant = "card",
  paused = false,
  resumeOnActivate = false,
  preview = false,
  // Listening practice needs sound; a muted preview is the fallback only when
  // the browser blocks unmuted autoplay or the reader turns it off.
  soundOn = true,
  onSoundChange,
  posterFit = "contain",
  posterFallbackUrl,
}: YouTubeMomentPlayerProps) {
  const isStage = variant === "stage";
  const embedBlocked = !moment.playableInEmbed;
  const [activated, setActivated] = useState(autoActivate);
  // Freeze the embed document once it exists. Loading a later cue through the
  // iframe `src` would reload the whole player, which is exactly the delay this
  // component avoids; subsequent cues go through the JS API instead.
  // Preview sound is requested from the first frame. Browsers may block
  // unmuted autoplay until a gesture, which surfaces as the tap-to-play state.
  // A warm, paused preview starts muted and without autoplay so a hidden player
  // never makes noise or asks the browser for a gesture before it is visible.
  // The embed's own loop and end are reserved for the fallback player: once the
  // JS API is available, `handleBoundary` owns the cue, and an end baked into
  // the iframe would outlive later seeks and cut a reused player's next cue.
  // An embed-blocked video never gets an iframe to begin with.
  const [iframeSrc, setIframeSrc] = useState<string | null>(() =>
    autoActivate && moment.playableInEmbed
      ? buildEmbedUrl(moment, preview && (!soundOn || paused), false, !paused)
      : null
  );
  const [reloadKey, setReloadKey] = useState(0);
  const [status, setStatus] = useState<PlayerStatus>(autoActivate ? (paused ? "paused" : "loading") : "idle");
  const showPause = status === "playing" || status === "loading";
  const [showLoadingBadge, setShowLoadingBadge] = useState(false);
  const [loop, setLoop] = useState(true);
  const [rate, setRate] = useState<number>(1);
  const [needsGesture, setNeedsGesture] = useState(false);
  const [apiUnavailable, setApiUnavailable] = useState(false);
  // A saved frame has no fallback and is simply hidden if it fails. A YouTube
  // cover tries its next quality once, then leaves the ink panel showing.
  const [posterAttempt, setPosterAttempt] = useState(0);
  useEffect(() => {
    setPosterAttempt(0);
  }, [posterUrl, posterFallbackUrl]);
  const resolvedPosterUrl = posterAttempt === 0 ? posterUrl : posterAttempt === 1 ? posterFallbackUrl : null;
  const failPoster = useCallback(() => setPosterAttempt(attempt => attempt + 1), []);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const playerRef = useRef<YouTubePlayer | null>(null);
  const playerReadyRef = useRef(false);
  const loadedVideoIdRef = useRef<string | null>(autoActivate ? moment.videoId : null);
  const loopRef = useRef(loop);
  const rateRef = useRef(rate);
  const momentRef = useRef(moment);
  const pausedRef = useRef(paused);
  const soundOnRef = useRef(soundOn);
  // The fallback iframe carries this sound state in its URL.
  const fallbackSoundRef = useRef(soundOn);
  const statusRef = useRef(status);
  const startedRef = useRef(false);
  const boundaryAtRef = useRef(0);
  const boundaryReadyAtRef = useRef(0);
  const gestureTimerRef = useRef<number | null>(null);
  /** The cue that was looping when the page became hidden, if any. */
  const hiddenPlaybackRef = useRef<{ watchUrl: string } | null>(null);
  const visibilityTimerRef = useRef<number | null>(null);
  const watchUrlRef = useRef("");

  loopRef.current = loop;
  rateRef.current = rate;
  momentRef.current = moment;
  pausedRef.current = paused;
  soundOnRef.current = soundOn;
  statusRef.current = status;

  const momentKey = `${moment.videoId}:${moment.startMs}:${moment.endMs}`;
  const watchUrl = youtubeMomentWatchUrl(moment);
  const rangeLabel = formatSubtitleRange(moment.startMs, moment.endMs);
  watchUrlRef.current = watchUrl;

  const clearGestureTimer = useCallback(() => {
    if (gestureTimerRef.current === null) return;
    window.clearTimeout(gestureTimerRef.current);
    gestureTimerRef.current = null;
  }, []);

  const armGestureTimer = useCallback(() => {
    clearGestureTimer();
    startedRef.current = false;
    gestureTimerRef.current = window.setTimeout(() => {
      gestureTimerRef.current = null;
      if (!startedRef.current) setNeedsGesture(true);
    }, GESTURE_GRACE_MS);
  }, [clearGestureTimer]);

  const markPlaying = useCallback((player: YouTubePlayer) => {
    startedRef.current = true;
    clearGestureTimer();
    setNeedsGesture(false);
    // Let the reported clock settle before boundary automation runs.
    boundaryReadyAtRef.current = Date.now() + SAME_VIDEO_SEEK_GUARD_MS;
    player.setPlaybackRate(rateRef.current);
    setStatus("playing");
  }, [clearGestureTimer]);

  /** Events can arrive from the video that was just replaced; ignore those. */
  const eventMatchesCurrentVideo = useCallback(() => {
    const player = playerRef.current;
    if (!player?.getVideoData) return true;
    try {
      const videoId = player.getVideoData().video_id;
      return !videoId || videoId === momentRef.current.videoId;
    } catch {
      return true;
    }
  }, []);

  /**
   * While a seek or video swap is settling, the player still reports the old
   * `currentTime`. Ignore boundary automation until the clock is back near the
   * new cue start; otherwise Next can immediately pause or loop the wrong
   * moment when the previous cue sat close to the new one.
   */
  const boundaryIsReady = useCallback(() => {
    if (Date.now() >= boundaryReadyAtRef.current) return true;
    const player = playerRef.current;
    if (!player) return false;
    const current = momentRef.current;
    const timeMs = player.getCurrentTime() * 1_000;
    // The guard only exists to ignore a stale clock while a seek or video swap
    // settles. A clock at the cue end is not stale: blocking here would let the
    // embed's own end/loop restart the video from 0 before the cue can loop.
    if (timeMs >= current.endMs - 250) return true;
    if (timeMs < current.startMs - 1_000 || timeMs > current.startMs + 1_500) return false;
    boundaryReadyAtRef.current = 0;
    return true;
  }, []);

  const handleBoundary = useCallback((force = false) => {
    const player = playerRef.current;
    if (!player) return false;
    if (force) {
      boundaryReadyAtRef.current = 0;
    } else if (!boundaryIsReady()) {
      return false;
    }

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
      boundaryReadyAtRef.current = Date.now() + SAME_VIDEO_SEEK_GUARD_MS;
      player.seekTo(momentRef.current.startMs / 1_000, true);
      player.playVideo();
      setStatus("playing");
      return true;
    }

    player.pauseVideo();
    setStatus("ended");
    return false;
  }, [boundaryIsReady]);

  useEffect(() => {
    if (!moment.playableInEmbed) return;
    // Warm the SDK while the facade is visible so the first deliberate play
    // only waits for the video stream, not for the API script.
    void loadYouTubeIframeApi().catch(() => undefined);
  }, [moment.playableInEmbed]);

  /**
   * A capture page can swap from an embed-blocked video to a playable one
   * without remounting this component. Seed the embed document again so the
   * player below has an iframe to attach to.
   */
  useEffect(() => {
    if (!activated || !moment.playableInEmbed) return;
    setIframeSrc(current => current ?? buildEmbedUrl(momentRef.current, preview && (!soundOnRef.current || pausedRef.current), false, !pausedRef.current));
  }, [activated, moment.playableInEmbed, preview]);

  useEffect(() => {
    if (!activated || !moment.playableInEmbed) return;
    const iframe = iframeRef.current;
    if (!iframe) return;

    let disposed = false;
    let player: YouTubePlayer | null = null;
    playerReadyRef.current = false;
    startedRef.current = false;
    clearGestureTimer();

    void loadYouTubeIframeApi().then((api) => {
      if (disposed) return;
      // A previous attempt may have failed transiently; this player is the
      // source of truth again now that the SDK is available.
      setApiUnavailable(false);
      player = new api.Player(iframe, {
        events: {
          onReady: (event) => {
            if (disposed) return;
            const target = event.target;
            const current = momentRef.current;
            const previousVideoId = loadedVideoIdRef.current;
            const sameVideo = previousVideoId === null || previousVideoId === current.videoId;
            loadedVideoIdRef.current = current.videoId;
            playerRef.current = target;
            playerReadyRef.current = true;
            boundaryReadyAtRef.current = Date.now() + (sameVideo ? SAME_VIDEO_SEEK_GUARD_MS : VIDEO_LOAD_GUARD_MS);

            target.setPlaybackRate(rateRef.current);
            // A preview asks for sound by default; a deliberate mute before the
            // API is ready still has to win, so read the latest intent. A warm
            // player stays muted until its card actually becomes visible.
            if (preview) {
              if (!pausedRef.current && soundOnRef.current) target.unMute();
              else target.mute();
            }
            if (sameVideo) {
              target.seekTo(current.startMs / 1_000, true);
            } else if (pausedRef.current) {
              target.cueVideoById(playbackOptions(current));
            } else {
              target.loadVideoById(playbackOptions(current));
            }

            if (pausedRef.current) {
              target.pauseVideo();
              setStatus("paused");
            } else {
              target.playVideo();
              setStatus("loading");
              armGestureTimer();
            }
          },
          onStateChange: (event) => {
            if (disposed || !eventMatchesCurrentVideo()) return;
            if (event.data === api.PlayerState.PLAYING) {
              if (pausedRef.current) {
                clearGestureTimer();
                setNeedsGesture(false);
                event.target.pauseVideo();
                setStatus("paused");
                return;
              }
              markPlaying(event.target);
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
            if (event.data === api.PlayerState.ENDED) handleBoundary(true);
          },
          onError: () => {
            if (disposed) return;
            // Keep the player object: a later cue on another video can still
            // retry through it even when this video refuses to embed.
            clearGestureTimer();
            setNeedsGesture(false);
            setStatus("error");
          },
        },
      });
      playerRef.current = player;
    }).catch(() => {
      if (disposed) return;
      // The iframe still plays from its start/end parameters; only the custom
      // looping and speed controls need the API. Treat it as playing so the
      // poster does not sit forever over a player we cannot observe.
      setApiUnavailable(true);
      clearGestureTimer();
      setNeedsGesture(false);
      setStatus("playing");
    });

    return () => {
      disposed = true;
      clearGestureTimer();
      playerReadyRef.current = false;
      playerRef.current = null;
      player?.destroy();
    };
  }, [activated, iframeSrc, moment.playableInEmbed, reloadKey, preview, armGestureTimer, clearGestureTimer, eventMatchesCurrentVideo, handleBoundary, markPlaying]);

  /**
   * Reuse the same player when the user moves between captures. A cue from the
   * same YouTube video is just a seek; a cue from another video is a
   * `loadVideoById` swap, not an iframe reload.
   */
  useEffect(() => {
    if (!activated || !moment.playableInEmbed) return;
    const current = momentRef.current;

    if (apiUnavailable) {
      setIframeSrc(buildEmbedUrl(current, preview && (!soundOnRef.current || pausedRef.current), preview, !pausedRef.current, true));
      if (pausedRef.current) {
        setStatus("paused");
      } else {
        setStatus("playing");
      }
      setNeedsGesture(false);
      return;
    }

    const player = playerRef.current;
    if (!player || !playerReadyRef.current) return;

    const sameVideo = loadedVideoIdRef.current === current.videoId;
    if (sameVideo && statusRef.current === "error") return;

    setNeedsGesture(false);
    boundaryReadyAtRef.current = Date.now() + (sameVideo ? SAME_VIDEO_SEEK_GUARD_MS : VIDEO_LOAD_GUARD_MS);

    if (sameVideo) {
      player.setPlaybackRate(rateRef.current);
      player.seekTo(current.startMs / 1_000, true);
      if (pausedRef.current) {
        player.pauseVideo();
        setStatus("paused");
      } else {
        player.playVideo();
        setStatus("loading");
        armGestureTimer();
      }
      return;
    }

    loadedVideoIdRef.current = current.videoId;
    if (pausedRef.current) {
      player.cueVideoById(playbackOptions(current));
      player.pauseVideo();
      setStatus("paused");
      return;
    }

    setStatus("loading");
    player.loadVideoById(playbackOptions(current));
    player.setPlaybackRate(rateRef.current);
    armGestureTimer();
  }, [activated, momentKey, apiUnavailable, armGestureTimer]);

  /**
   * A seek on the video that is already loaded can finish without emitting a
   * state change. Poll the player as a fallback so the loading poster clears
   * and boundary automation resumes even when the event never arrives.
   */
  useEffect(() => {
    if (status !== "loading" || apiUnavailable) return;
    const interval = window.setInterval(() => {
      const player = playerRef.current;
      if (!player || !playerReadyRef.current || pausedRef.current || !eventMatchesCurrentVideo()) return;
      // 1 is YT.PlayerState.PLAYING. Check the clock too, so a state that has
      // not caught up with the seek yet cannot clear the poster early.
      if (player.getPlayerState?.() !== 1) return;
      const current = momentRef.current;
      const timeMs = player.getCurrentTime() * 1_000;
      if (timeMs < current.startMs - 1_000 || timeMs > current.endMs) return;
      markPlaying(player);
    }, 250);
    return () => window.clearInterval(interval);
  }, [status, apiUnavailable, eventMatchesCurrentVideo, markPlaying]);

  useEffect(() => {
    if (status !== "loading" || needsGesture || paused) {
      setShowLoadingBadge(false);
      return;
    }
    const timer = window.setTimeout(() => setShowLoadingBadge(true), LOADING_BADGE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [status, needsGesture, paused]);

  useEffect(() => {
    if (paused) {
      const player = playerRef.current;
      if (!player) return;
      player.pauseVideo();
      // A pooled preview can stay mounted for a long time while hidden. Muting
      // it as well means a slow pause can never leak a moment of audio.
      if (preview) player.mute();
      setStatus("paused");
      clearGestureTimer();
      return;
    }
    if (!resumeOnActivate) return;
    if (statusRef.current === "playing" || statusRef.current === "loading" || statusRef.current === "error") return;

    if (apiUnavailable) {
      // Without the JS API the embed URL owns autoplay and mute. Rebuild it for
      // the now-visible card; the same URL bails out if another effect already
      // did the work.
      setIframeSrc(buildEmbedUrl(momentRef.current, preview && !soundOnRef.current, preview, true, true));
      setStatus("playing");
      setNeedsGesture(false);
      return;
    }

    const player = playerRef.current;
    if (!player || !playerReadyRef.current) return;
    if (preview) {
      if (soundOnRef.current) player.unMute();
      else player.mute();
    }
    player.setPlaybackRate(rateRef.current);
    // The pool keeps a player paused where it stopped. Restart the cue itself so
    // a card always previews its own timestamp, and so a pause near the cue end
    // can never leave playback to the embed's own loop.
    boundaryReadyAtRef.current = Date.now() + SAME_VIDEO_SEEK_GUARD_MS;
    player.seekTo(momentRef.current.startMs / 1_000, true);
    player.playVideo();
    setStatus("loading");
    armGestureTimer();
  }, [paused, resumeOnActivate, apiUnavailable, preview, clearGestureTimer, armGestureTimer]);

  /** A preview's sound follows the card's intent without rebuilding the iframe. */
  useEffect(() => {
    if (!preview || pausedRef.current) return;
    const player = playerRef.current;
    if (!player || !playerReadyRef.current) return;
    if (soundOn) player.unMute();
    else player.mute();
  }, [preview, soundOn]);

  /**
   * The fallback iframe carries its mute flag in the URL, so the rare browser
   * without the JS API needs a fresh document when the preview asks for sound.
   */
  useEffect(() => {
    if (!preview || !apiUnavailable) return;
    if (fallbackSoundRef.current === soundOn) return;
    fallbackSoundRef.current = soundOn;
    setIframeSrc(buildEmbedUrl(momentRef.current, !soundOn, true, !pausedRef.current, true));
    setReloadKey(value => value + 1);
  }, [preview, apiUnavailable, soundOn]);

  /**
   * YouTube's embedded player pauses when the app is backgrounded on Chrome
   * Android, including an installed PWA. When that interrupts a looping cue,
   * say so on return and point at YouTube, where background playback is
   * available. Browsers that keep playing (for example Brave) report PLAYING
   * and never see this hint.
   */
  useEffect(() => {
    if (!activated) return;

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        hiddenPlaybackRef.current = loopRef.current
          && (statusRef.current === "playing" || statusRef.current === "loading")
          ? { watchUrl: watchUrlRef.current }
          : null;
        return;
      }

      const interrupted = hiddenPlaybackRef.current;
      hiddenPlaybackRef.current = null;
      if (!interrupted) return;

      if (visibilityTimerRef.current !== null) window.clearTimeout(visibilityTimerRef.current);
      visibilityTimerRef.current = window.setTimeout(() => {
        visibilityTimerRef.current = null;
        const player = playerRef.current;
        if (!player || !playerReadyRef.current || pausedRef.current || statusRef.current === "error") return;

        let playerState: number | undefined;
        try {
          playerState = player.getPlayerState?.();
        } catch {
          playerState = undefined;
        }
        // PLAYING, BUFFERING, and CUED mean the cue survived backgrounding.
        // Do not nag a browser that already does what the reader wants.
        if (playerState === 1 || playerState === 3 || playerState === 5) return;

        toast.info("YouTube paused this looping cue in the background.", {
          id: BACKGROUND_TOAST_ID,
          description: "Open the moment on YouTube to keep listening. Background play may need YouTube Premium.",
          duration: 10_000,
          action: {
            label: "Open on YouTube",
            onClick: () => window.open(interrupted.watchUrl, "_blank", "noopener,noreferrer"),
          },
        });
      }, VISIBILITY_SETTLE_MS);
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (visibilityTimerRef.current !== null) {
        window.clearTimeout(visibilityTimerRef.current);
        visibilityTimerRef.current = null;
      }
    };
  }, [activated]);

  useEffect(() => {
    if (status !== "playing") return;
    const interval = window.setInterval(() => {
      const player = playerRef.current;
      if (!player || !eventMatchesCurrentVideo()) return;
      if (player.getCurrentTime() * 1_000 >= momentRef.current.endMs - 120) handleBoundary();
    }, 250);
    return () => window.clearInterval(interval);
  }, [status, eventMatchesCurrentVideo, handleBoundary]);

  useEffect(() => () => clearGestureTimer(), [clearGestureTimer]);

  const activate = () => {
    loadedVideoIdRef.current = momentRef.current.videoId;
    setIframeSrc(buildEmbedUrl(momentRef.current, preview && (!soundOnRef.current || pausedRef.current), apiUnavailable && preview, !pausedRef.current, apiUnavailable));
    setStatus("loading");
    setActivated(true);
  };

  const replay = () => {
    const player = playerRef.current;
    if (!player || !playerReadyRef.current) {
      setNeedsGesture(false);
      setStatus(apiUnavailable ? "playing" : "loading");
      setIframeSrc(buildEmbedUrl(momentRef.current, preview && (!soundOnRef.current || pausedRef.current), apiUnavailable && preview, !pausedRef.current, apiUnavailable));
      setReloadKey(value => value + 1);
      return;
    }
    // The tap that dismisses "Tap to play" is the user gesture the browser
    // needs, so apply the card's sound intent before starting playback.
    if (preview) {
      if (soundOnRef.current) player.unMute();
      else player.mute();
    }
    boundaryReadyAtRef.current = Date.now() + SAME_VIDEO_SEEK_GUARD_MS;
    player.setPlaybackRate(rateRef.current);
    player.seekTo(momentRef.current.startMs / 1_000, true);
    player.playVideo();
    setStatus("playing");
    setNeedsGesture(false);
    clearGestureTimer();
  };

  const togglePlayback = () => {
    const player = playerRef.current;
    if (!player || !playerReadyRef.current || apiUnavailable) {
      replay();
      return;
    }
    if (statusRef.current === "playing" || statusRef.current === "loading") {
      player.pauseVideo();
      setStatus("paused");
      return;
    }
    if (statusRef.current === "ended") {
      replay();
      return;
    }
    player.playVideo();
    setStatus("loading");
    setNeedsGesture(false);
    clearGestureTimer();
  };

  const toggleLoop = () => {
    const next = !loop;
    setLoop(next);
    loopRef.current = next;
    if (next && status === "ended") replay();

    if (next && !hasSeenLoopHint()) {
      markLoopHintSeen();
      toast.info("Looping plays only while this screen stays open.", {
        id: BACKGROUND_TOAST_ID,
        description: "YouTube pauses embedded playback when you leave the app.",
        duration: 7_000,
      });
    }
  };

  const changeRate = (next: number) => {
    setRate(next);
    rateRef.current = next;
    playerRef.current?.setPlaybackRate(next);
  };

  return <div className={cn(
    "overflow-hidden rounded-2xl",
    preview
      ? "h-full rounded-none"
      : isStage
        ? "border-2 border-white/30 bg-sticker-ink shadow-[6px_6px_0_rgba(255,255,255,0.08)]"
        : "border-2 border-ink bg-card shadow-hard",
  )}>
    <div className={cn("relative w-full overflow-hidden bg-sticker-ink", preview ? "h-full" : "aspect-video")}>
      {embedBlocked
        ? <EmbedBlockedPanel
          posterUrl={posterUrl}
          preview={preview}
          rangeLabel={rangeLabel}
          watchUrl={watchUrl}
        />
        : activated
        ? <>
          {status === "error"
            ? <div role="alert" className="pointer-events-auto grid h-full place-items-center gap-3 px-6 text-center text-sticker-ivory">
              <YoutubeLogo size={40} weight="fill" />
              <div>
                <p className="font-bold">YouTube refused to play this moment in the app.</p>
                <p className="mt-1 text-sm text-sticker-ivory/75">The video may be private, age-restricted, or the channel may have changed its embedding settings.</p>
              </div>
              <Button asChild variant="ivory" size="sm"><a href={watchUrl} target="_blank" rel="noreferrer">Open on YouTube <ArrowSquareOut weight="bold" /></a></Button>
            </div>
            : <>
              {iframeSrc && <iframe
                key={reloadKey}
                ref={iframeRef}
                title={title ? `YouTube: ${title}` : "YouTube moment"}
                src={iframeSrc}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                referrerPolicy="strict-origin-when-cross-origin"
                className="absolute inset-0 h-full w-full border-0"
              />}
              {/* The saved frame stands in while the next cue seeks or buffers,
                  so Next never looks like a blank player. */}
              {resolvedPosterUrl && status === "loading" && <img
                src={resolvedPosterUrl}
                alt=""
                aria-hidden="true"
                onError={failPoster}
                className={cn("pointer-events-none absolute inset-0 h-full w-full", posterFit === "cover" ? "object-cover" : "object-contain")}
              />}
              {showLoadingBadge && (
                <div role="status" className="pointer-events-none absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-md border border-sticker-ivory/25 bg-sticker-ink/70 px-2 py-1 font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-sticker-ivory/80">
                  <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-sticker-yellow" />
                  Loading cue…
                </div>
              )}
              {/* A paused embed draws its own info cards, recommendations, and
                  branding over the cue. Cover it with the saved frame so pausing
                  stays inside the app instead of turning into a YouTube screen. */}
              {!preview && status === "paused" && !paused && (
                <button
                  type="button"
                  onClick={togglePlayback}
                  aria-label="Resume this moment"
                  className="pointer-events-auto absolute inset-0 z-10 grid place-items-center overflow-hidden bg-sticker-ink/65 text-sticker-ivory"
                >
                  {resolvedPosterUrl && <img
                    src={resolvedPosterUrl}
                    alt=""
                    aria-hidden="true"
                    onError={failPoster}
                    className={cn("absolute inset-0 h-full w-full opacity-40", posterFit === "cover" ? "object-cover" : "object-contain")}
                  />}
                  <span aria-hidden className="absolute inset-0 bg-gradient-to-t from-sticker-ink/85 via-sticker-ink/25 to-sticker-ink/70" />
                  <span className="absolute left-3 top-3"><Sticker tone="pink">Paused</Sticker></span>
                  <span className="relative grid size-16 place-items-center rounded-full border-2 border-sticker-ink bg-sticker-yellow text-sticker-ink shadow-hard-lg">
                    <Play size={28} weight="fill" />
                  </span>
                  <span className="absolute bottom-3 left-3 right-3 flex min-w-0 flex-wrap items-end justify-between gap-2">
                    <span className="min-w-0 truncate text-left text-sm font-bold">
                      {title ?? "YouTube"}
                      {channel ? <span className="font-normal text-sticker-ivory/70"> · {channel}</span> : null}
                    </span>
                    <span className="shrink-0 rounded-md border border-sticker-ivory/35 bg-sticker-ink/55 px-2 py-0.5 font-mono text-[0.6875rem] font-bold tracking-[0.08em]">{rangeLabel}</span>
                  </span>
                </button>
              )}
              {needsGesture && (
                <button type="button" onClick={replay} className="pointer-events-auto absolute inset-0 grid place-items-center bg-sticker-ink/55 text-sticker-ivory">
                  <span className="grid size-16 place-items-center rounded-full border-2 border-sticker-ink bg-sticker-yellow text-sticker-ink shadow-hard-lg"><Play size={28} weight="fill" /></span>
                  <span className="absolute left-1/2 top-[calc(50%+2.75rem)] -translate-x-1/2 whitespace-nowrap font-mono text-[0.6875rem] font-bold uppercase tracking-[0.14em]">Tap to play</span>
                </button>
              )}
              {!preview && status === "ended" && (
                <button type="button" onClick={replay} className="pointer-events-auto absolute inset-0 grid place-items-center bg-sticker-ink/55 text-sticker-ivory">
                  <span className="grid size-16 place-items-center rounded-full border-2 border-sticker-ink bg-sticker-yellow text-sticker-ink shadow-hard-lg"><ArrowClockwise size={26} weight="bold" /></span>
                  <span className="absolute left-1/2 top-[calc(50%+2.75rem)] -translate-x-1/2 whitespace-nowrap font-mono text-[0.6875rem] font-bold uppercase tracking-[0.14em]">Replay moment</span>
                </button>
              )}
              {preview && (
                <div className="pointer-events-auto absolute bottom-2 right-2 z-10 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onSoundChange?.(!soundOn)}
                    aria-label={soundOn ? "Mute this moment" : "Unmute this moment"}
                    aria-pressed={soundOn}
                    className="grid size-9 place-items-center rounded-full border-2 border-sticker-ink bg-sticker-yellow text-sticker-ink shadow-hard-sm"
                  >
                    {soundOn ? <SpeakerHigh size={16} weight="fill" /> : <SpeakerSlash size={16} weight="fill" />}
                  </button>
                  <a
                    href={watchUrl}
                    target="_blank"
                    rel="noreferrer"
                    aria-label="Open this moment on YouTube"
                    className="grid size-9 place-items-center rounded-full border-2 border-sticker-ivory bg-sticker-ink/70 text-sticker-ivory"
                  >
                    <ArrowSquareOut size={15} weight="bold" />
                  </a>
                </div>
              )}
            </>}
        </>
        : <>
          {resolvedPosterUrl
            ? <img src={resolvedPosterUrl} alt="" onError={failPoster} className={cn("h-full w-full", posterFit === "cover" ? "object-cover" : "object-contain")} />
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
            <span className="shrink-0 rounded-md border border-sticker-ivory/35 bg-sticker-ink/55 px-2 py-0.5 font-mono text-[0.6875rem] font-bold tracking-[0.08em]">{rangeLabel}</span>
          </div>
        </>}
    </div>

    {!preview && (embedBlocked
      ? <div className={cn(
        "flex flex-wrap items-center justify-between gap-2 px-3 py-3",
        isStage ? "border-t border-white/15 bg-black/25" : "border-t-2 border-ink bg-card",
      )}>
        <p className={cn("text-xs", isStage ? "text-sticker-ivory/70" : "text-muted-foreground")}>
          Embedding is disabled for this video, so this moment opens on YouTube.
        </p>
        <a href={watchUrl} target="_blank" rel="noreferrer" aria-label="Watch this moment on YouTube" className={cn("inline-flex items-center gap-1.5 font-mono text-[0.6875rem] font-bold uppercase tracking-[0.1em] underline decoration-2 underline-offset-4", isStage ? "text-sticker-ivory/75 hover:text-sticker-ivory" : "hover:text-foreground")}>
          Watch at {rangeLabel}
          <ArrowSquareOut size={12} weight="bold" />
        </a>
      </div>
      : <div className={cn(
        "flex flex-wrap items-center gap-2 px-3 py-3",
        isStage ? "border-t border-white/15 bg-black/25" : "border-t-2 border-ink bg-card",
      )}>
        <Button type="button" size="sm" variant={isStage ? "ghost" : "secondary"} className={isStage ? "border-white/30 text-white hover:border-white/50 hover:bg-white/10" : undefined} onClick={togglePlayback} disabled={!activated || status === "error" || paused} aria-label={showPause ? "Pause moment" : "Play moment"}>
          {showPause ? <Pause weight="fill" /> : <Play weight="fill" />} {showPause ? "Pause" : "Play"}
        </Button>
        <Button type="button" size="sm" variant={isStage ? "ghost" : "secondary"} className={isStage ? "border-white/30 text-white hover:border-white/50 hover:bg-white/10" : undefined} onClick={replay} disabled={!activated || status === "error"}>
          <ArrowClockwise weight="bold" /> Replay
        </Button>
        <Button type="button" size="sm" variant={loop ? "pink" : isStage ? "ghost" : "secondary"} className={isStage && !loop ? "border-white/30 text-white hover:border-white/50 hover:bg-white/10" : undefined} aria-pressed={loop} onClick={toggleLoop} disabled={!activated || status === "error" || apiUnavailable} title="Loop this cue. YouTube pauses embedded playback when the app is in the background.">
          <Repeat weight="bold" /> {loop ? "Looping" : "Loop"}
        </Button>
        <div role="group" aria-label="Playback speed" className="flex items-center gap-1">
          {SPEEDS.map(value => <Button key={value} type="button" size="sm" variant={rate === value ? "cyan" : "ghost"} className={isStage && rate !== value ? "border-white/30 text-white hover:border-white/50 hover:bg-white/10" : undefined} aria-pressed={rate === value} onClick={() => changeRate(value)} disabled={!activated || status === "error" || apiUnavailable}>{value}×</Button>)}
        </div>
        <a href={watchUrl} target="_blank" rel="noreferrer" aria-label="Open on YouTube" className={cn("ml-auto inline-flex items-center gap-1.5 font-mono text-[0.6875rem] font-bold uppercase tracking-[0.1em] underline decoration-2 underline-offset-4", isStage ? "text-sticker-ivory/75 hover:text-sticker-ivory" : "hover:text-foreground")}>
          <span className={isStage ? "hidden sm:inline" : undefined}>Open on YouTube</span>
          <ArrowSquareOut size={12} weight="bold" />
        </a>
      </div>)}

    {!preview && !isStage && contextText?.trim() && <div className="border-t-2 border-ink bg-sticker-ivory px-4 py-3 text-sticker-ink"><MarkdownText value={contextText} className="line-clamp-3 text-sm italic" /></div>}
  </div>;
}

type EmbedBlockedPanelProps = {
  posterUrl?: string | null | undefined;
  preview: boolean;
  rangeLabel: string;
  watchUrl: string;
};

/**
 * Replaces the iframe when the channel disallows embedding. The still frame
 * still gives the cue a visual anchor; the only playback path is YouTube.
 */
function EmbedBlockedPanel({ posterUrl, preview, rangeLabel, watchUrl }: EmbedBlockedPanelProps) {
  if (preview) {
    return <div className="relative h-full w-full overflow-hidden bg-sticker-ink">
      {posterUrl && <img src={posterUrl} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full object-cover opacity-60" />}
      <div className="absolute inset-0 bg-gradient-to-t from-sticker-ink/90 via-sticker-ink/35 to-sticker-ink/10" />
      <div className="absolute left-3 top-3"><Sticker tone="pink"><YoutubeLogo size={12} weight="fill" /> Plays on YouTube</Sticker></div>
      <a
        href={watchUrl}
        target="_blank"
        rel="noreferrer"
        aria-label={`Watch ${rangeLabel} on YouTube`}
        className="pointer-events-auto absolute bottom-2 right-2 inline-flex items-center gap-1.5 rounded-md border border-sticker-ivory/35 bg-sticker-ink/80 px-2 py-1 font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-sticker-ivory hover:bg-sticker-ink"
      >
        {rangeLabel}
        <ArrowSquareOut size={12} weight="bold" />
      </a>
    </div>;
  }

  return <div role="group" aria-label="Playback on YouTube" className="relative grid h-full w-full place-items-center overflow-hidden px-6 text-center text-sticker-ivory">
    {posterUrl && <img src={posterUrl} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full object-contain opacity-35" />}
    <div className="absolute inset-0 bg-sticker-ink/65" />
    <div className="relative grid justify-items-center gap-3">
      <YoutubeLogo size={40} weight="fill" />
      <div>
        <p className="font-bold">This moment plays on YouTube.</p>
        <p className="mt-1 text-sm text-sticker-ivory/75">Embedding is disabled for this video, so the player stays closed here.</p>
      </div>
      <Button asChild variant="ivory" size="sm">
        <a href={watchUrl} target="_blank" rel="noreferrer">Watch on YouTube at {rangeLabel} <ArrowSquareOut weight="bold" /></a>
      </Button>
    </div>
  </div>;
}
