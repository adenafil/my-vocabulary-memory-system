import { describe, expect, test } from "vitest";
import { canEditMomentTiming, formatMomentTimestamp, isYouTubeCapture, parseYouTubeTime, parseYouTubeVideoId, resolveYouTubeMoment, youtubeMomentWatchUrl, youtubeThumbnailUrl } from "./youtube-moment";

describe("parseYouTubeVideoId", () => {
  test("reads every common YouTube URL shape", () => {
    expect(parseYouTubeVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(parseYouTubeVideoId("https://youtu.be/dQw4w9WgXcQ?t=42")).toBe("dQw4w9WgXcQ");
    expect(parseYouTubeVideoId("https://www.youtube.com/shorts/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(parseYouTubeVideoId("https://www.youtube.com/embed/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(parseYouTubeVideoId("https://m.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(parseYouTubeVideoId("https://music.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(parseYouTubeVideoId("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
  });

  test("rejects other hosts and malformed ids", () => {
    expect(parseYouTubeVideoId("https://example.com/watch?v=dQw4w9WgXcQ")).toBeNull();
    expect(parseYouTubeVideoId("https://www.youtube.com/watch?v=too-short")).toBeNull();
    expect(parseYouTubeVideoId("https://www.youtube.com/playlist?list=PL123")).toBeNull();
    expect(parseYouTubeVideoId("not a url")).toBeNull();
    expect(parseYouTubeVideoId(null)).toBeNull();
    expect(parseYouTubeVideoId("")).toBeNull();
  });
});

describe("parseYouTubeTime", () => {
  test("understands seconds, suffixed seconds, and clock notation", () => {
    expect(parseYouTubeTime("90")).toBe(90_000);
    expect(parseYouTubeTime("90s")).toBe(90_000);
    expect(parseYouTubeTime("1m30s")).toBe(90_000);
    expect(parseYouTubeTime("1h2m3s")).toBe(3_723_000);
    expect(parseYouTubeTime("0s")).toBe(0);
  });

  test("returns null for missing or malformed values", () => {
    expect(parseYouTubeTime(null)).toBeNull();
    expect(parseYouTubeTime("")).toBeNull();
    expect(parseYouTubeTime("soon")).toBeNull();
    expect(parseYouTubeTime("1m30")).toBeNull();
  });
});

describe("resolveYouTubeMoment", () => {
  test("pads a subtitle cue on both sides", () => {
    const moment = resolveYouTubeMoment({
      sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=165s",
      subtitleStartMs: 165_000,
      subtitleEndMs: 166_000,
    });

    expect(moment).toEqual({
      videoId: "dQw4w9WgXcQ",
      startMs: 164_800,
      endMs: 166_500,
      hasCueRange: true,
      playableInEmbed: true,
    });
  });

  test("never pads below zero", () => {
    const moment = resolveYouTubeMoment({
      sourceUrl: "https://youtu.be/dQw4w9WgXcQ",
      subtitleStartMs: 0,
      subtitleEndMs: 900,
    });

    expect(moment?.startMs).toBe(0);
    expect(moment?.endMs).toBe(1_500);
  });

  test("falls back to the t parameter when there is no cue timing", () => {
    const moment = resolveYouTubeMoment({
      sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m30s",
      subtitleStartMs: null,
      subtitleEndMs: null,
    });

    expect(moment).toEqual({
      videoId: "dQw4w9WgXcQ",
      startMs: 90_000,
      endMs: 96_000,
      hasCueRange: false,
      playableInEmbed: true,
    });
  });

  test("uses a default six-second window from the start when nothing is known", () => {
    const moment = resolveYouTubeMoment({
      sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    });

    expect(moment?.startMs).toBe(0);
    expect(moment?.endMs).toBe(6_000);
  });

  test("repairs an end that is not after the start", () => {
    const moment = resolveYouTubeMoment({
      sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      subtitleStartMs: 10_000,
      subtitleEndMs: 9_000,
    });

    expect(moment?.endMs).toBe(16_500);
  });

  test("carries the channel's embedding permission", () => {
    const blocked = resolveYouTubeMoment({
      sourceUrl: "https://youtu.be/dQw4w9WgXcQ",
      playableInEmbed: false,
    });
    expect(blocked?.playableInEmbed).toBe(false);

    const allowed = resolveYouTubeMoment({
      sourceUrl: "https://youtu.be/dQw4w9WgXcQ",
      playableInEmbed: true,
    });
    expect(allowed?.playableInEmbed).toBe(true);

    // Older payloads predate the flag; they keep the normal player.
    const legacy = resolveYouTubeMoment({ sourceUrl: "https://youtu.be/dQw4w9WgXcQ" });
    expect(legacy?.playableInEmbed).toBe(true);
  });

  test("returns null for non-YouTube sources", () => {
    expect(resolveYouTubeMoment({ sourceUrl: "https://example.com/article" })).toBeNull();
    expect(resolveYouTubeMoment({ sourceUrl: null, subtitleStartMs: 1_000 })).toBeNull();
  });
});

describe("youtubeMomentWatchUrl", () => {
  test("keeps the start second on the canonical watch URL", () => {
    const moment = resolveYouTubeMoment({
      sourceUrl: "https://youtu.be/dQw4w9WgXcQ",
      subtitleStartMs: 165_800,
      subtitleEndMs: 166_500,
    });
    expect(youtubeMomentWatchUrl(moment!)).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=165s");
  });
});

describe("youtubeThumbnailUrl", () => {
  test("points at the medium thumbnail for a loading poster", () => {
    expect(youtubeThumbnailUrl({ videoId: "dQw4w9WgXcQ" })).toBe("https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg");
  });

  test("asks for the HD still on a large cover", () => {
    expect(youtubeThumbnailUrl({ videoId: "dQw4w9WgXcQ" }, "maxresdefault")).toBe("https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg");
  });
});

describe("formatMomentTimestamp", () => {
  test("uses YouTube's shortened clock under an hour", () => {
    expect(formatMomentTimestamp(205_000)).toBe("03:25");
    expect(formatMomentTimestamp(12_000)).toBe("00:12");
  });

  test("keeps the hour past sixty minutes", () => {
    expect(formatMomentTimestamp(3_723_000)).toBe("1:02:03");
    expect(formatMomentTimestamp(3_600_000)).toBe("1:00:00");
  });
});

describe("isYouTubeCapture", () => {
  test("recognizes the source label and every YouTube URL shape", () => {
    expect(isYouTubeCapture({ sourceType: "YouTube" })).toBe(true);
    expect(isYouTubeCapture({ sourceType: " youtube " })).toBe(true);
    expect(isYouTubeCapture({ sourceUrl: "https://youtu.be/dQw4w9WgXcQ" })).toBe(true);
    expect(isYouTubeCapture({ sourceUrl: "https://www.youtube.com/shorts/dQw4w9WgXcQ" })).toBe(true);
  });

  test("leaves films, articles, and other links alone", () => {
    expect(isYouTubeCapture({ sourceType: "film", sourceUrl: "https://example.com/film" })).toBe(false);
    expect(isYouTubeCapture({ sourceType: null, sourceUrl: null })).toBe(false);
    expect(isYouTubeCapture({ sourceType: "YouTube", sourceUrl: null })).toBe(true);
  });
});

describe("canEditMomentTiming", () => {
  test("allows a YouTube moment with cue timing, merged or not", () => {
    const base = {
      kind: "image" as const,
      sourceType: "YouTube",
      sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      subtitleStartMs: 12_000,
      subtitleEndMs: 14_000,
    };
    expect(canEditMomentTiming(base)).toBe(true);
    const merged = { ...base, frameCount: 3, frames: [{}, {}, {}] };
    expect(canEditMomentTiming(merged)).toBe(true);
  });

  test("rejects text, non-YouTube, and captures without cue timing", () => {
    expect(canEditMomentTiming({ kind: "text", sourceType: "YouTube", subtitleStartMs: 0, subtitleEndMs: 1_000 })).toBe(false);
    expect(canEditMomentTiming({ kind: "image", sourceType: "film", sourceUrl: "https://example.com/film", subtitleStartMs: 0, subtitleEndMs: 1_000 })).toBe(false);
    expect(canEditMomentTiming({ kind: "image", sourceType: "YouTube", subtitleStartMs: null, subtitleEndMs: null })).toBe(false);
  });
});
