import { afterEach, describe, expect, test, vi } from "vitest";
import {
  getLoopingSpeech,
  getLoopingSpeechPlayback,
  getLoopingSpeechPlaybackFor,
  publishLoopingSpeechPlayback,
  startLoopingSpeech,
  stopLoopingSpeech,
  stopLoopingSpeechForIds,
  subscribeToLoopingSpeech,
  subscribeToLoopingSpeechPlayback,
  toggleLoopingSpeech,
} from "./looping-speech-session";

const first = { id: "capture-1", text: "The rain stopped over the city." };
const second = { id: "capture-2", text: "A second passage." };

afterEach(() => stopLoopingSpeech());

describe("looping speech session", () => {
  test("toggle starts a capture and a second toggle stops it", () => {
    expect(getLoopingSpeech()).toBeNull();

    toggleLoopingSpeech(first);
    expect(getLoopingSpeech()).toEqual(first);

    toggleLoopingSpeech(first);
    expect(getLoopingSpeech()).toBeNull();
  });

  test("starting another capture replaces the owner", () => {
    startLoopingSpeech(first);
    startLoopingSpeech(second);

    expect(getLoopingSpeech()).toEqual(second);
  });

  test("a stale stop does not silence the newer capture", () => {
    startLoopingSpeech(first);
    startLoopingSpeech(second);

    stopLoopingSpeech(first.id);
    expect(getLoopingSpeech()).toEqual(second);

    stopLoopingSpeech(second.id);
    expect(getLoopingSpeech()).toBeNull();
  });

  test("stopping without an id clears every owner", () => {
    startLoopingSpeech(second);
    stopLoopingSpeech();
    expect(getLoopingSpeech()).toBeNull();
  });

  test("stopping for a set of ids leaves an owner outside the set reading", () => {
    startLoopingSpeech(first);

    stopLoopingSpeechForIds([second.id]);
    expect(getLoopingSpeech()).toEqual(first);

    stopLoopingSpeechForIds([first.id, second.id]);
    expect(getLoopingSpeech()).toBeNull();
  });

  test("notifies subscribers on every ownership change", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToLoopingSpeech(listener);

    startLoopingSpeech(first);
    toggleLoopingSpeech(second);
    stopLoopingSpeech();
    unsubscribe();
    startLoopingSpeech(first);

    expect(listener).toHaveBeenCalledTimes(3);
  });

  test("publishes spoken ranges separately so the active reader shape stays unchanged", () => {
    const ownership = vi.fn();
    const playbackListener = vi.fn();
    const unsubscribeOwnership = subscribeToLoopingSpeech(ownership);
    const unsubscribePlayback = subscribeToLoopingSpeechPlayback(playbackListener);

    startLoopingSpeech(first);
    expect(getLoopingSpeech()).toEqual(first);
    expect(getLoopingSpeech()).not.toHaveProperty("range");
    expect(getLoopingSpeechPlayback()).toEqual({ id: first.id, status: "idle", range: null });
    expect(getLoopingSpeechPlaybackFor(first.id)).toEqual({ id: first.id, status: "idle", range: null });
    expect(getLoopingSpeechPlaybackFor(second.id)).toBeNull();

    publishLoopingSpeechPlayback(first.id, { status: "playing", range: { start: 0, end: 3 } });
    expect(getLoopingSpeechPlayback()).toEqual({ id: first.id, status: "playing", range: { start: 0, end: 3 } });
    expect(getLoopingSpeechPlaybackFor(first.id)?.range).toEqual({ start: 0, end: 3 });
    expect(getLoopingSpeechPlaybackFor(second.id)).toBeNull();
    expect(ownership).toHaveBeenCalledTimes(1);
    expect(playbackListener).toHaveBeenCalledTimes(2);

    // Publishing the same range again is a no-op for subscribers.
    publishLoopingSpeechPlayback(first.id, { status: "playing", range: { start: 0, end: 3 } });
    expect(playbackListener).toHaveBeenCalledTimes(2);

    // A stale driver cannot publish onto a newer active capture.
    publishLoopingSpeechPlayback(second.id, { status: "playing", range: { start: 1, end: 2 } });
    expect(getLoopingSpeechPlaybackFor(first.id)?.range).toEqual({ start: 0, end: 3 });

    stopLoopingSpeech();
    expect(getLoopingSpeechPlayback()).toBeNull();
    expect(getLoopingSpeechPlaybackFor(first.id)).toBeNull();
    expect(playbackListener).toHaveBeenCalledTimes(3);
    unsubscribeOwnership();
    unsubscribePlayback();
  });

  test("starting a replacement capture resets playback to idle", () => {
    startLoopingSpeech(first);
    publishLoopingSpeechPlayback(first.id, { status: "playing", range: { start: 4, end: 8 } });

    startLoopingSpeech(second);
    expect(getLoopingSpeechPlayback()).toEqual({ id: second.id, status: "idle", range: null });
    expect(getLoopingSpeechPlaybackFor(first.id)).toBeNull();
  });
});
