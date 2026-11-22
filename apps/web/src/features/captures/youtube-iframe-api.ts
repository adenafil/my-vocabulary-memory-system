export type YouTubePlaybackOptions = {
  videoId: string;
  startSeconds?: number;
  endSeconds?: number;
};

export type YouTubePlayer = {
  cueVideoById(options: YouTubePlaybackOptions): void;
  destroy(): void;
  getCurrentTime(): number;
  getPlayerState?(): number;
  getVideoData?(): { video_id?: string };
  loadVideoById(options: YouTubePlaybackOptions): void;
  mute(): void;
  pauseVideo(): void;
  playVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  setPlaybackRate(rate: number): void;
  unMute(): void;
};

export type YouTubePlayerEvent = {
  target: YouTubePlayer;
  data: number;
};

export type YouTubePlayerOptions = {
  videoId?: string;
  playerVars?: Record<string, string | number>;
  events?: {
    onReady?: (event: { target: YouTubePlayer }) => void;
    onStateChange?: (event: YouTubePlayerEvent) => void;
    onError?: (event: YouTubePlayerEvent) => void;
  };
};

type YouTubePlayerConstructor = new (element: HTMLElement | string, options: YouTubePlayerOptions) => YouTubePlayer;

export type YouTubeIframeApi = {
  Player: YouTubePlayerConstructor;
  PlayerState: {
    UNSTARTED: -1;
    ENDED: 0;
    PLAYING: 1;
    PAUSED: 2;
    BUFFERING: 3;
    CUED: 5;
  };
};

declare global {
  interface Window {
    YT?: YouTubeIframeApi;
    onYouTubeIframeAPIReady?: () => void;
  }
}

const SCRIPT_ID = "youtube-iframe-api";
let apiPromise: Promise<YouTubeIframeApi> | null = null;

type NetworkInformation = {
  saveData?: boolean;
  effectiveType?: string;
};

/**
 * Page-load warming spends bandwidth before the reader asks for a video, so
 * honor Save-Data and the slowest effective connection types.
 */
export function shouldWarmYouTubePlayback(): boolean {
  if (typeof navigator === "undefined") return false;
  const connection = (navigator as Navigator & { connection?: NetworkInformation }).connection;
  if (connection?.saveData) return false;
  return connection?.effectiveType !== "slow-2g" && connection?.effectiveType !== "2g";
}

/** Loads the YouTube IFrame API once and keeps the promise for later players. */
export function loadYouTubeIframeApi(timeoutMs = 10_000): Promise<YouTubeIframeApi> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;

  apiPromise = new Promise<YouTubeIframeApi>((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      apiPromise = null;
      document.getElementById(SCRIPT_ID)?.remove();
      reject(new Error("YouTube player did not load in time."));
    }, timeoutMs);

    const finish = () => {
      const api = window.YT;
      if (!api?.Player) {
        window.clearTimeout(timeout);
        apiPromise = null;
        reject(new Error("YouTube player API is unavailable."));
        return;
      }
      window.clearTimeout(timeout);
      resolve(api);
    };

    const previousReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previousReady?.();
      finish();
    };

    if (document.getElementById(SCRIPT_ID)) return;

    const script = document.createElement("script");
    script.id = SCRIPT_ID;
    script.src = "https://www.youtube.com/iframe_api";
    script.async = true;
    script.onerror = () => {
      window.clearTimeout(timeout);
      apiPromise = null;
      script.remove();
      reject(new Error("YouTube player script failed to load."));
    };
    document.head.appendChild(script);
  });

  return apiPromise;
}
