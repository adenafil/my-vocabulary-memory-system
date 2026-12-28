import { afterEach, describe, expect, test } from "vitest";
import { decideCaptureDetailShortcut, hasOpenCaptureShortcutOverlay, type CaptureDetailShortcutContext, type CaptureDetailShortcutEvent } from "./capture-detail-shortcuts";

function keyEvent(key: string, overrides: Partial<CaptureDetailShortcutEvent> = {}): CaptureDetailShortcutEvent {
  return { key, ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, target: document.body, ...overrides };
}

const ready: CaptureDetailShortcutContext = { enabled: true, canCurate: true, dialogOpen: false, hasTextSelection: false };

afterEach(() => {
  document.body.innerHTML = "";
});

describe("capture detail shortcut decision", () => {
  test("maps Ctrl and Cmd combinations to the four capture actions", () => {
    expect(decideCaptureDetailShortcut(keyEvent("c"), ready)).toBe("curate");
    expect(decideCaptureDetailShortcut(keyEvent("E"), ready)).toBe("edit-details");
    expect(decideCaptureDetailShortcut(keyEvent("a"), ready)).toBe("add-term");
    expect(decideCaptureDetailShortcut(keyEvent("d"), ready)).toBe("delete");
    expect(decideCaptureDetailShortcut(keyEvent("e", { ctrlKey: false, metaKey: true }), ready)).toBe("edit-details");
  });

  test("requires exactly one primary modifier without Alt or Shift", () => {
    expect(decideCaptureDetailShortcut(keyEvent("c", { ctrlKey: false }), ready)).toBeNull();
    expect(decideCaptureDetailShortcut(keyEvent("c", { metaKey: true }), ready)).toBeNull();
    expect(decideCaptureDetailShortcut(keyEvent("c", { altKey: true }), ready)).toBeNull();
    expect(decideCaptureDetailShortcut(keyEvent("c", { shiftKey: true }), ready)).toBeNull();
    expect(decideCaptureDetailShortcut(keyEvent("x"), ready)).toBeNull();
    expect(decideCaptureDetailShortcut(keyEvent("constructor"), ready)).toBeNull();
  });

  test("ignores disabled, prevented, repeated, and composing events", () => {
    expect(decideCaptureDetailShortcut(keyEvent("c"), { ...ready, enabled: false })).toBeNull();
    expect(decideCaptureDetailShortcut(keyEvent("c", { defaultPrevented: true }), ready)).toBeNull();
    expect(decideCaptureDetailShortcut(keyEvent("c", { repeat: true }), ready)).toBeNull();
    expect(decideCaptureDetailShortcut(keyEvent("c", { isComposing: true }), ready)).toBeNull();
    expect(decideCaptureDetailShortcut(keyEvent("c"), { ...ready, dialogOpen: true })).toBeNull();
  });

  test("stays quiet inside editable fields so native editing shortcuts keep working", () => {
    const input = document.createElement("input");
    const textarea = document.createElement("textarea");
    const select = document.createElement("select");
    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    const nested = document.createElement("span");
    editable.append(nested);
    document.body.append(input, textarea, select, editable);

    expect(decideCaptureDetailShortcut(keyEvent("c", { target: input }), ready)).toBeNull();
    expect(decideCaptureDetailShortcut(keyEvent("a", { target: textarea }), ready)).toBeNull();
    expect(decideCaptureDetailShortcut(keyEvent("d", { target: select }), ready)).toBeNull();
    expect(decideCaptureDetailShortcut(keyEvent("e", { target: nested }), ready)).toBeNull();
  });

  test("curate is a no-op when already curated or when a text selection should copy", () => {
    expect(decideCaptureDetailShortcut(keyEvent("c"), { ...ready, canCurate: false })).toBeNull();
    expect(decideCaptureDetailShortcut(keyEvent("c"), { ...ready, hasTextSelection: true })).toBeNull();
    expect(decideCaptureDetailShortcut(keyEvent("e"), { ...ready, hasTextSelection: true })).toBe("edit-details");
  });

  test("detects open dialogs, menus, listboxes, and native modals", () => {
    expect(hasOpenCaptureShortcutOverlay()).toBe(false);
    for (const html of [
      '<div role="dialog"></div>',
      '<div role="alertdialog"></div>',
      '<div role="menu"></div>',
      '<div role="listbox"></div>',
      "<dialog open></dialog>",
    ]) {
      document.body.innerHTML = html;
      expect(hasOpenCaptureShortcutOverlay()).toBe(true);
    }
    document.body.innerHTML = "<dialog></dialog>";
    expect(hasOpenCaptureShortcutOverlay()).toBe(false);
  });
});
