import { afterEach, describe, expect, test, vi } from "vitest";
import { getLoopingSpeech, startLoopingSpeech, stopLoopingSpeech, stopLoopingSpeechForIds, subscribeToLoopingSpeech, toggleLoopingSpeech } from "./looping-speech-session";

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
});
