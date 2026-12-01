export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (target.isContentEditable) return true;
  const editable = target.closest("[contenteditable]");
  if (editable && editable.getAttribute("contenteditable") !== "false") return true;
  return false;
}

export function hasShortcutModifier(event: { ctrlKey: boolean; metaKey: boolean; altKey: boolean }): boolean {
  return event.ctrlKey || event.metaKey || event.altKey;
}

export function isDialogOpen(root: Document = document): boolean {
  // Native modals carry the implicit dialog role, not a role attribute.
  return root.querySelector('[role="dialog"], [role="alertdialog"], dialog[open]') !== null;
}

export function focusTermSearch(root: Document = document): boolean {
  const field = root.getElementById("term-search");
  if (!(field instanceof HTMLElement)) return false;
  field.focus();
  if (field instanceof HTMLInputElement) field.select();
  return true;
}

export type GlobalShortcutAction = "focus-search" | "open-help" | "close-help" | "open-archive";

type ShortcutEvent = {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  target: EventTarget | null;
};

/**
 * Pure decision function for the v1 global shortcut contract.
 * `/` focuses the page filter, `?` opens help, `Cmd/Ctrl+K` opens the archive
 * search, and `Escape` only closes help (Radix owns its own dialogs).
 * `j`/`k` capture navigation is intentionally unhandled in this release.
 */
export function decideGlobalShortcut(
  event: ShortcutEvent,
  options: { helpOpen: boolean; dialogOpen: boolean },
): GlobalShortcutAction | null {
  if (event.key.toLowerCase() === "k" && (event.ctrlKey || event.metaKey)) {
    return options.dialogOpen || options.helpOpen ? null : "open-archive";
  }
  if (hasShortcutModifier(event)) return null;
  if (event.key === "Escape") return options.helpOpen ? "close-help" : null;
  if (options.helpOpen) return null;
  if (isEditableTarget(event.target)) return null;
  if (options.dialogOpen) return null;
  if (event.key === "/") return "focus-search";
  if (event.key === "?") return "open-help";
  return null;
}
