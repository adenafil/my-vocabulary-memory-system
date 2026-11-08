import { act, renderHook } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { useCaptureSelection } from "./use-capture-selection";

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
});
