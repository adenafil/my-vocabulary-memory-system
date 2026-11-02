import { describe, expect, test } from "bun:test";
import {
  isYouTubeVideoId,
  parseYouTubeUrl,
  YouTubeUrlError,
} from "../../src/modules/video-imports/youtube-url";

const VIDEO_ID = "fNvBsfb3TzU";

describe("parseYouTubeUrl", () => {
  test("normalizes every accepted watch shape to one canonical URL", () => {
    const inputs = [
      `https://www.youtube.com/watch?v=${VIDEO_ID}`,
      `https://youtube.com/watch?v=${VIDEO_ID}&t=42s`,
      `https://m.youtube.com/watch?v=${VIDEO_ID}&feature=share`,
      `https://music.youtube.com/watch?v=${VIDEO_ID}`,
      `https://youtu.be/${VIDEO_ID}`,
      `https://www.youtu.be/${VIDEO_ID}?si=tracking`,
      `https://www.youtube.com/shorts/${VIDEO_ID}`,
      `https://www.youtube.com/embed/${VIDEO_ID}`,
      `https://www.youtube.com/v/${VIDEO_ID}`,
      `  https://www.youtube.com/watch?v=${VIDEO_ID}  `,
    ];

    for (const input of inputs) {
      expect(parseYouTubeUrl(input)).toEqual({
        videoId: VIDEO_ID,
        canonicalUrl: `https://www.youtube.com/watch?v=${VIDEO_ID}`,
      });
    }
  });

  test("accepts a trailing slash and host casing", () => {
    expect(parseYouTubeUrl(`https://WWW.YouTube.Com/watch/?v=${VIDEO_ID}`).videoId).toBe(VIDEO_ID);
  });

  test("rejects non-YouTube hosts and unsafe URL shapes", () => {
    const invalid = [
      "",
      "   ",
      "not a url",
      `ftp://youtube.com/watch?v=${VIDEO_ID}`,
      `javascript:alert(1)//youtube.com/watch?v=${VIDEO_ID}`,
      `https://youtube.com.evil.example/watch?v=${VIDEO_ID}`,
      `https://evil.example/youtube.com/watch?v=${VIDEO_ID}`,
      `https://user:pass@youtube.com/watch?v=${VIDEO_ID}`,
      `https://youtube.com:8443/watch?v=${VIDEO_ID}`,
      "https://www.youtube.com/",
      "https://www.youtube.com/watch",
      `https://www.youtube.com/watch?v=${VIDEO_ID}x`,
      `https://www.youtube.com/watch?v=${VIDEO_ID.slice(0, 10)}`,
      `https://youtu.be/${VIDEO_ID}/extra`,
      "https://youtu.be/",
      "https://www.youtube.com/shorts/",
      "https://www.youtube.com/embed/../../etc/passwd",
    ];

    for (const input of invalid) {
      expect(() => parseYouTubeUrl(input)).toThrow(YouTubeUrlError);
      expect(() => parseYouTubeUrl(input)).toThrow(expect.objectContaining({ code: "YOUTUBE_URL_INVALID" }));
    }
  });

  test("rejects a long input before parsing it", () => {
    expect(() => parseYouTubeUrl(`https://youtu.be/${"a".repeat(2_001)}`)).toThrow(
      expect.objectContaining({ code: "YOUTUBE_URL_INVALID" }),
    );
  });

  test("rejects playlists explicitly instead of importing the first video", () => {
    const playlists = [
      "https://www.youtube.com/playlist?list=PL123",
      `https://www.youtube.com/watch?v=${VIDEO_ID}&list=PL123`,
      `https://www.youtube.com/watch?list=PL123&v=${VIDEO_ID}`,
      "https://youtu.be/playlist?list=PL123",
    ];

    for (const input of playlists) {
      expect(() => parseYouTubeUrl(input)).toThrow(
        expect.objectContaining({ code: "YOUTUBE_PLAYLIST_UNSUPPORTED" }),
      );
    }
  });

  test("rejects live URLs explicitly", () => {
    for (const input of [
      "https://www.youtube.com/live/abcdefghijk",
      "https://www.youtube.com/live",
      "https://www.youtube.com/live?feature=share",
    ]) {
      expect(() => parseYouTubeUrl(input)).toThrow(
        expect.objectContaining({ code: "YOUTUBE_LIVE_URL_UNSUPPORTED" }),
      );
    }
  });
});

describe("isYouTubeVideoId", () => {
  test("accepts exactly eleven URL-safe characters", () => {
    expect(isYouTubeVideoId(VIDEO_ID)).toBeTrue();
    expect(isYouTubeVideoId("abc_DEF-123")).toBeTrue();
  });

  test("rejects anything shorter, longer, or with punctuation", () => {
    for (const value of ["", "abc", "abcdefghij", `${VIDEO_ID}l`, "abcdefghij!", "abcdefghij."]) {
      expect(isYouTubeVideoId(value)).toBeFalse();
    }
  });
});
