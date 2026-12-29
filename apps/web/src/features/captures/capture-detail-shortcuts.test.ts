import { afterEach, describe, expect, test } from "vitest";
import { decideCaptureDetailShortcut, detectCaptureDetailShortcutLayer, type CaptureDetailShortcutContext, type CaptureDetailShortcutEvent } from "./capture-detail-shortcuts";

function keyEvent(key: string, overrides: Partial<CaptureDetailShortcutEvent> = {}): CaptureDetailShortcutEvent {
  return { key, ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, target: document.body, ...overrides };
}

const ready: CaptureDetailShortcutContext = { enabled: true, busy: false, canCurate: true, layer: "none", hasTextSelection: false };

afterEach(() => {
  document.body.innerHTML = "";
});

describe("capture detail shortcut decision", () => {
  test("maps Ctrl and Cmd combinations to the four base capture actions", () => {
    expect(decideCaptureDetailShortcut(keyEvent("c"), ready)).toBe("curate");
    expect(decideCaptureDetailShortcut(keyEvent("E"), ready)).toBe("open-edit-details");
    expect(decideCaptureDetailShortcut(keyEvent("a"), ready)).toBe("open-add-term");
    expect(decideCaptureDetailShortcut(keyEvent("d"), ready)).toBe("open-delete");
    expect(decideCaptureDetailShortcut(keyEvent("e", { ctrlKey: false, metaKey: true }), ready)).toBe("open-edit-details");
  });

  test("requires exactly one primary modifier without Alt or Shift", () => {
    expect(decideCaptureDetailShortcut(keyEvent("c", { ctrlKey: false }), ready)).toBeNull();
    expect(decideCaptureDetailShortcut(keyEvent("c", { metaKey: true }), ready)).toBeNull();
    expect(decideCaptureDetailShortcut(keyEvent("c", { altKey: true }), ready)).toBeNull();
    expect(decideCaptureDetailShortcut(keyEvent("c", { shiftKey: true }), ready)).toBeNull();
    expect(decideCaptureDetailShortcut(keyEvent("x"), ready)).toBeNull();
    expect(decideCaptureDetailShortcut(keyEvent("constructor"), ready)).toBeNull();
  });

  test("ignores disabled, prevented, repeated, and composing events on every layer", () => {
    for (const layer of ["none", "edit-details", "add-term", "delete"] as const) {
      const context = { ...ready, layer };
      const key = layer === "edit-details" ? "e" : layer === "add-term" ? "a" : "d";
      expect(decideCaptureDetailShortcut(keyEvent(key), { ...context, enabled: false })).toBeNull();
      expect(decideCaptureDetailShortcut(keyEvent(key, { defaultPrevented: true }), context)).toBeNull();
      expect(decideCaptureDetailShortcut(keyEvent(key, { repeat: true }), context)).toBeNull();
      expect(decideCaptureDetailShortcut(keyEvent(key, { isComposing: true }), context)).toBeNull();
    }
  });

  test("stays quiet inside editable fields on the base page so native editing shortcuts keep working", () => {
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
    expect(decideCaptureDetailShortcut(keyEvent("e"), { ...ready, hasTextSelection: true })).toBe("open-edit-details");
  });

  test("toggles and saves in the Edit details sheet, including inside editable fields", () => {
    const sheet = document.createElement("div");
    sheet.setAttribute("role", "dialog");
    sheet.setAttribute("data-capture-shortcut-layer", "edit-details");
    const input = document.createElement("input");
    const textarea = document.createElement("textarea");
    input.value = "existing note";
    textarea.value = "existing passage";
    sheet.append(input, textarea, document.createElement("button"));
    document.body.append(sheet);
    const layer = detectCaptureDetailShortcutLayer();
    const context = { ...ready, layer };

    expect(layer).toBe("edit-details");
    expect(decideCaptureDetailShortcut(keyEvent("e", { target: input }), context)).toBe("close-edit-details");
    expect(decideCaptureDetailShortcut(keyEvent("s", { target: textarea }), context)).toBe("save-edit-details");
    expect(decideCaptureDetailShortcut(keyEvent("s", { ctrlKey: false, metaKey: true, target: input }), context)).toBe("save-edit-details");
    expect(decideCaptureDetailShortcut(keyEvent("a", { target: document.body }), context)).toBeNull();
    expect(decideCaptureDetailShortcut(keyEvent("d", { target: document.body }), context)).toBeNull();
    expect(decideCaptureDetailShortcut(keyEvent("e", { target: document.body }), { ...context, busy: true })).toBe("close-edit-details");
  });

  test("closes Add term with A unless a non-empty editable field owns Select All", () => {
    const sheet = document.createElement("div");
    sheet.setAttribute("role", "dialog");
    sheet.setAttribute("data-capture-shortcut-layer", "add-term");
    const emptyInput = document.createElement("input");
    const filledInput = document.createElement("input");
    filledInput.value = "keep up";
    const emptyTextarea = document.createElement("textarea");
    const filledTextarea = document.createElement("textarea");
    filledTextarea.value = "set aside";
    const emptyEditable = document.createElement("div");
    emptyEditable.setAttribute("contenteditable", "true");
    const filledEditable = document.createElement("div");
    filledEditable.setAttribute("contenteditable", "true");
    const nested = document.createElement("span");
    nested.textContent = "keep up";
    filledEditable.append(nested);
    const select = document.createElement("select");
    sheet.append(emptyInput, filledInput, emptyTextarea, filledTextarea, emptyEditable, filledEditable, select, document.createElement("button"));
    document.body.append(sheet);
    const context = { ...ready, layer: detectCaptureDetailShortcutLayer() };

    expect(context.layer).toBe("add-term");
    expect(decideCaptureDetailShortcut(keyEvent("a", { target: emptyInput }), context)).toBe("close-add-term");
    expect(decideCaptureDetailShortcut(keyEvent("a", { target: emptyTextarea }), context)).toBe("close-add-term");
    expect(decideCaptureDetailShortcut(keyEvent("a", { target: emptyEditable }), context)).toBe("close-add-term");
    expect(decideCaptureDetailShortcut(keyEvent("a", { target: select }), context)).toBe("close-add-term");
    expect(decideCaptureDetailShortcut(keyEvent("a", { target: document.body }), context)).toBe("close-add-term");
    expect(decideCaptureDetailShortcut(keyEvent("a", { target: filledInput }), context)).toBeNull();
    expect(decideCaptureDetailShortcut(keyEvent("a", { target: filledTextarea }), context)).toBeNull();
    expect(decideCaptureDetailShortcut(keyEvent("a", { target: filledEditable }), context)).toBeNull();
    expect(decideCaptureDetailShortcut(keyEvent("a", { target: nested }), context)).toBeNull();
    expect(decideCaptureDetailShortcut(keyEvent("e", { target: document.body }), context)).toBeNull();
    expect(decideCaptureDetailShortcut(keyEvent("s", { target: document.body }), context)).toBeNull();
  });

  test("closes delete confirmation with D and keeps other layered shortcuts quiet", () => {
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "alertdialog");
    dialog.setAttribute("data-capture-shortcut-layer", "delete");
    document.body.append(dialog);
    const context = { ...ready, layer: detectCaptureDetailShortcutLayer() };

    expect(context.layer).toBe("delete");
    expect(decideCaptureDetailShortcut(keyEvent("d"), context)).toBe("close-delete");
    expect(decideCaptureDetailShortcut(keyEvent("d", { ctrlKey: false, metaKey: true }), context)).toBe("close-delete");
    expect(decideCaptureDetailShortcut(keyEvent("e"), context)).toBeNull();
    expect(decideCaptureDetailShortcut(keyEvent("a"), context)).toBeNull();
    expect(decideCaptureDetailShortcut(keyEvent("s"), context)).toBeNull();
  });

  test("base shortcuts stay quiet while busy", () => {
    expect(decideCaptureDetailShortcut(keyEvent("e"), { ...ready, busy: true })).toBeNull();
    expect(decideCaptureDetailShortcut(keyEvent("c"), { ...ready, busy: true })).toBeNull();
  });

  test("detects open dialogs, menus, listboxes, native modals, and marked layers", () => {
    expect(detectCaptureDetailShortcutLayer()).toBe("none");
    for (const html of [
      '<div role="dialog"></div>',
      '<div role="alertdialog"></div>',
      '<div role="menu"></div>',
      '<div role="listbox"></div>',
      "<dialog open></dialog>",
    ]) {
      document.body.innerHTML = html;
      expect(detectCaptureDetailShortcutLayer()).toBe("other");
    }
    document.body.innerHTML = '<div role="dialog" data-capture-shortcut-layer="edit-details"></div><div role="listbox"></div>';
    expect(detectCaptureDetailShortcutLayer()).toBe("other");
    document.body.innerHTML = '<div role="dialog" data-capture-shortcut-layer="edit-details"></div><div role="dialog" data-capture-shortcut-layer="delete"></div>';
    expect(detectCaptureDetailShortcutLayer()).toBe("other");
    document.body.innerHTML = "<dialog></dialog>";
    expect(detectCaptureDetailShortcutLayer()).toBe("none");
  });
});
