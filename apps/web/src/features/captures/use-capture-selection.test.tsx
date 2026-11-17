import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { getLoopingSpeech, startLoopingSpeech, stopLoopingSpeech } from "@/features/speech/looping-speech-session";
import { useCaptureSelection } from "./use-capture-selection";

const looped = { id: "cap-1", text: "The rain stopped over the city." };
const outside = { id: "cap-2", text: "A second passage." };

afterEach(() => stopLoopingSpeech());

describe("capture selection", () => {
  test("starts from a held capture and toggles ids without duplicates", () => {
    const { result } = renderHook(() => useCaptureSelection());

    act(() => result.current.start("cap-1"));
    expect(result.current.selecting).toBe(true);
    expect(result.current.selected).toEqual(["cap-1"]);

    act(() => result.current.start("cap-1"));
    expect(result.current.selected).toEqual(["cap-1"]);

    act(() => result.current.toggle("cap-2"));
    expect(result.current.selected).toEqual(["cap-1", "cap-2"]);

    act(() => result.current.toggle("cap-1"));
    expect(result.current.selected).toEqual(["cap-2"]);
  });

  test("begins an empty selection and cancels back to the grid", () => {
    const { result } = renderHook(() => useCaptureSelection());

    act(() => result.current.begin());
    expect(result.current.selecting).toBe(true);
    expect(result.current.selected).toEqual([]);

    act(() => result.current.start("cap-1"));
    act(() => result.current.cancel());
    expect(result.current.selecting).toBe(false);
    expect(result.current.selected).toEqual([]);
  });

  test("selects every loaded id once and clears without leaving selection mode", () => {
    const { result } = renderHook(() => useCaptureSelection());

    act(() => result.current.selectAll(["cap-1", "cap-2", "cap-1"]));
    expect(result.current.selecting).toBe(true);
    expect(result.current.selected).toEqual(["cap-1", "cap-2"]);

    act(() => result.current.clear());
    expect(result.current.selecting).toBe(true);
    expect(result.current.selected).toEqual([]);
  });

  test("clearing the selection stops a loop owned by a selected capture", () => {
    const { result } = renderHook(() => useCaptureSelection());

    act(() => result.current.selectAll([looped.id]));
    startLoopingSpeech(looped);
    act(() => result.current.clear());

    expect(getLoopingSpeech()).toBeNull();
  });

  test("clearing the selection leaves a loop owned by another capture reading", () => {
    const { result } = renderHook(() => useCaptureSelection());

    act(() => result.current.selectAll([outside.id]));
    startLoopingSpeech(looped);
    act(() => result.current.clear());

    expect(getLoopingSpeech()).toEqual(looped);
  });

  test("cancelling the selection stops a loop owned by a selected capture", () => {
    const { result } = renderHook(() => useCaptureSelection());

    act(() => result.current.selectAll([looped.id]));
    startLoopingSpeech(looped);
    act(() => result.current.cancel());

    expect(result.current.selecting).toBe(false);
    expect(getLoopingSpeech()).toBeNull();
  });

  test("cancelling an empty selection leaves the loop reading", () => {
    const { result } = renderHook(() => useCaptureSelection());

    startLoopingSpeech(looped);
    act(() => result.current.cancel());

    expect(getLoopingSpeech()).toEqual(looped);
  });
});
