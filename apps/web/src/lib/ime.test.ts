import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { describe, expect, test } from "vitest";
import { isImeComposing, isImeConfirmingEnter } from "./ime";

function keydown(init: KeyboardEventInit) {
  return { nativeEvent: new KeyboardEvent("keydown", { key: "Enter", ...init }) } as unknown as ReactKeyboardEvent;
}

describe("IME keyboard helpers", () => {
  test("detects an active composition", () => {
    expect(isImeComposing(keydown({ isComposing: true }))).toBe(true);
    expect(isImeComposing(keydown({}))).toBe(false);
  });

  test("treats both composition flags as an IME-confirming Enter", () => {
    expect(isImeConfirmingEnter(keydown({ isComposing: true }))).toBe(true);
    expect(isImeConfirmingEnter(keydown({ keyCode: 229 }))).toBe(true);
  });

  test("lets a normal Enter through", () => {
    expect(isImeConfirmingEnter(keydown({}))).toBe(false);
  });
});
