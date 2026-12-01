import { describe, expect, test } from "vitest";
import { decideGlobalShortcut, focusTermSearch, hasShortcutModifier, isDialogOpen, isEditableTarget } from "./shortcuts";

function keyEvent(key: string, target: EventTarget | null = document.body, modifiers = {}) {
  return { key, target, ctrlKey: false, metaKey: false, altKey: false, ...modifiers };
}

describe("shortcut guards", () => {
  test("detects editable targets", () => {
    const input = document.createElement("input");
    const textarea = document.createElement("textarea");
    const select = document.createElement("select");
    const div = document.createElement("div");
    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    document.body.append(input, textarea, select, div, editable);
    expect(isEditableTarget(input)).toBe(true);
    expect(isEditableTarget(textarea)).toBe(true);
    expect(isEditableTarget(select)).toBe(true);
    expect(isEditableTarget(div)).toBe(false);
    expect(isEditableTarget(editable)).toBe(true);
    expect(isEditableTarget(null)).toBe(false);
    input.remove();
    textarea.remove();
    select.remove();
    div.remove();
    editable.remove();
  });

  test("detects modifier combinations", () => {
    expect(hasShortcutModifier({ ctrlKey: true, metaKey: false, altKey: false })).toBe(true);
    expect(hasShortcutModifier({ ctrlKey: false, metaKey: true, altKey: false })).toBe(true);
    expect(hasShortcutModifier({ ctrlKey: false, metaKey: false, altKey: true })).toBe(true);
    expect(hasShortcutModifier({ ctrlKey: false, metaKey: false, altKey: false })).toBe(false);
  });

  test("slash focuses search only outside editing contexts", () => {
    expect(decideGlobalShortcut(keyEvent("/"), { helpOpen: false, dialogOpen: false })).toBe("focus-search");
    const input = document.createElement("input");
    document.body.append(input);
    expect(decideGlobalShortcut(keyEvent("/", input), { helpOpen: false, dialogOpen: false })).toBeNull();
    expect(decideGlobalShortcut(keyEvent("/", document.body, { ctrlKey: true }), { helpOpen: false, dialogOpen: false })).toBeNull();
    expect(decideGlobalShortcut(keyEvent("/"), { helpOpen: true, dialogOpen: false })).toBeNull();
    expect(decideGlobalShortcut(keyEvent("/"), { helpOpen: false, dialogOpen: true })).toBeNull();
    input.remove();
  });

  test("question opens help and escape only closes owned help", () => {
    expect(decideGlobalShortcut(keyEvent("?"), { helpOpen: false, dialogOpen: false })).toBe("open-help");
    expect(decideGlobalShortcut(keyEvent("?"), { helpOpen: true, dialogOpen: false })).toBeNull();
    expect(decideGlobalShortcut(keyEvent("Escape"), { helpOpen: true, dialogOpen: true })).toBe("close-help");
    expect(decideGlobalShortcut(keyEvent("Escape"), { helpOpen: false, dialogOpen: false })).toBeNull();
  });

  test("capture navigation keys stay unhandled in this release", () => {
    expect(decideGlobalShortcut(keyEvent("j"), { helpOpen: false, dialogOpen: false })).toBeNull();
    expect(decideGlobalShortcut(keyEvent("k"), { helpOpen: false, dialogOpen: false })).toBeNull();
  });

  test("command or control K opens the archive search", () => {
    expect(decideGlobalShortcut(keyEvent("k", document.body, { metaKey: true }), { helpOpen: false, dialogOpen: false })).toBe("open-archive");
    expect(decideGlobalShortcut(keyEvent("K", document.body, { ctrlKey: true }), { helpOpen: false, dialogOpen: false })).toBe("open-archive");
    expect(decideGlobalShortcut(keyEvent("k", document.body, { metaKey: true }), { helpOpen: false, dialogOpen: true })).toBeNull();
    expect(decideGlobalShortcut(keyEvent("k", document.body, { metaKey: true }), { helpOpen: true, dialogOpen: false })).toBeNull();
  });
});

describe("term search focus", () => {
  test("focuses and selects the terms search field when mounted", () => {
    document.body.innerHTML = '<input id="term-search" value="shell" />';
    const field = document.getElementById("term-search") as HTMLInputElement;
    expect(focusTermSearch()).toBe(true);
    expect(document.activeElement).toBe(field);
    document.body.innerHTML = "";
  });

  test("is a no-op when the search field is absent", () => {
    document.body.innerHTML = "";
    expect(focusTermSearch()).toBe(false);
  });

  test("detects open dialogs", () => {
    document.body.innerHTML = "";
    expect(isDialogOpen()).toBe(false);
    document.body.innerHTML = '<div role="dialog">help</div>';
    expect(isDialogOpen()).toBe(true);
    document.body.innerHTML = '<dialog open>help</dialog>';
    expect(isDialogOpen()).toBe(true);
    document.body.innerHTML = "";
  });
});
