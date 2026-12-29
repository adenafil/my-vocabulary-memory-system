import { useEffect, useRef } from "react";
import { isEditableTarget } from "@/features/shortcuts/shortcuts";

export type CaptureDetailShortcutAction =
  | "curate"
  | "open-edit-details"
  | "close-edit-details"
  | "save-edit-details"
  | "open-add-term"
  | "close-add-term"
  | "open-delete"
  | "close-delete";

/**
 * The shortcut layer that currently owns the keyboard. Only the edit-details,
 * add-term, and delete overlays carry a layer marker; every other dialog,
 * menu, or listbox counts as "other" and keeps capture shortcuts quiet.
 */
export type CaptureDetailShortcutLayer = "none" | "edit-details" | "add-term" | "delete" | "other";

export const CAPTURE_SHORTCUT_LAYER_ATTRIBUTE = "data-capture-shortcut-layer";

const CAPTURE_SHORTCUT_KEYS = new Map<string, "curate" | "open-edit-details" | "open-add-term" | "open-delete">([
  ["c", "curate"],
  ["e", "open-edit-details"],
  ["a", "open-add-term"],
  ["d", "open-delete"],
]);

const CAPTURE_SHORTCUT_OVERLAY_SELECTOR = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], dialog[open]';

export type CaptureDetailShortcutEvent = {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  defaultPrevented?: boolean;
  target: EventTarget | null;
};

export type CaptureDetailShortcutContext = {
  /** False while the capture is unavailable or its navigation is in progress. */
  enabled: boolean;
  /** False while a capture mutation is pending. Base-page shortcuts stay quiet; open sheets can still close. */
  busy?: boolean;
  /** False when the capture is already curated. */
  canCurate: boolean;
  /** Which overlay currently owns the keyboard. */
  layer: CaptureDetailShortcutLayer;
  /** A non-empty document selection should keep native Copy on Ctrl/Cmd+C. */
  hasTextSelection: boolean;
};

function hasEditableText(target: EventTarget | null): boolean {
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return target.value.length > 0;
  if (target instanceof HTMLSelectElement) return false;
  if (!(target instanceof HTMLElement)) return false;
  const editable = target.isContentEditable ? target : target.closest("[contenteditable]");
  return Boolean(editable && editable.getAttribute("contenteditable") !== "false" && (editable.textContent ?? "").length > 0);
}

function decideLayerShortcut(event: CaptureDetailShortcutEvent, context: CaptureDetailShortcutContext): CaptureDetailShortcutAction | null {
  const key = event.key.toLowerCase();
  if (context.layer === "edit-details") {
    if (key === "e") return "close-edit-details";
    if (key === "s") return "save-edit-details";
    return null;
  }
  if (context.layer === "add-term") {
    if (key !== "a") return null;
    // Add term opens with an empty, auto-focused search field. Leave a
    // non-empty field to native Select All; close when focus is elsewhere.
    if (isEditableTarget(event.target) && hasEditableText(event.target)) return null;
    return "close-add-term";
  }
  if (context.layer === "delete") {
    return key === "d" ? "close-delete" : null;
  }
  return null;
}

/**
 * Pure decision function for capture detail shortcuts.
 *
 * With no overlay, Ctrl/Cmd+C curates, E opens Edit details, A opens Add term,
 * and D opens delete confirmation. While one of those overlays is the top
 * layer, its shortcut toggles it closed; Ctrl/Cmd+S saves Edit details.
 * Ctrl/Cmd+E and Ctrl/Cmd+S stay active inside Edit details fields, while
 * Ctrl/Cmd+A leaves Select All alone in a non-empty Add term field. Nested or
 * unrelated overlays keep every shortcut quiet.
 */
export function decideCaptureDetailShortcut(
  event: CaptureDetailShortcutEvent,
  context: CaptureDetailShortcutContext,
): CaptureDetailShortcutAction | null {
  if (!context.enabled || event.defaultPrevented || event.repeat || event.isComposing) return null;
  if (event.ctrlKey === event.metaKey || event.altKey || event.shiftKey) return null;
  if (context.layer !== "none") return decideLayerShortcut(event, context);
  if (context.busy || isEditableTarget(event.target)) return null;
  const action = CAPTURE_SHORTCUT_KEYS.get(event.key.toLowerCase());
  if (!action) return null;
  if (action === "curate" && (!context.canCurate || context.hasTextSelection)) return null;
  return action;
}

/** Finds the single overlay that owns the keyboard, if it is one of the togglable capture sheets. */
export function detectCaptureDetailShortcutLayer(root: Document = document): CaptureDetailShortcutLayer {
  const overlays = root.querySelectorAll(CAPTURE_SHORTCUT_OVERLAY_SELECTOR);
  if (overlays.length === 0) return "none";
  if (overlays.length > 1) return "other";
  const layer = overlays[0]?.getAttribute(CAPTURE_SHORTCUT_LAYER_ATTRIBUTE);
  return layer === "edit-details" || layer === "add-term" || layer === "delete" ? layer : "other";
}

function hasDocumentTextSelection(): boolean {
  const selection = document.getSelection();
  return Boolean(selection && !selection.isCollapsed && selection.toString().length > 0);
}

type CaptureDetailShortcutsOptions = {
  enabled: boolean;
  busy?: boolean;
  canCurate: boolean;
  onCurate: () => void;
  onOpenEditDetails: () => void;
  onCloseEditDetails: () => void;
  onSaveEditDetails: () => void;
  onOpenAddTerm: () => void;
  onCloseAddTerm: () => void;
  onOpenDelete: () => void;
  onCloseDelete: () => void;
};

/** Wires the capture detail shortcut contract to the page's existing actions. */
export function useCaptureDetailShortcuts({
  enabled,
  busy = false,
  canCurate,
  onCurate,
  onOpenEditDetails,
  onCloseEditDetails,
  onSaveEditDetails,
  onOpenAddTerm,
  onCloseAddTerm,
  onOpenDelete,
  onCloseDelete,
}: CaptureDetailShortcutsOptions) {
  const handlers = useRef({
    onCurate,
    onOpenEditDetails,
    onCloseEditDetails,
    onSaveEditDetails,
    onOpenAddTerm,
    onCloseAddTerm,
    onOpenDelete,
    onCloseDelete,
  });
  handlers.current = {
    onCurate,
    onOpenEditDetails,
    onCloseEditDetails,
    onSaveEditDetails,
    onOpenAddTerm,
    onCloseAddTerm,
    onOpenDelete,
    onCloseDelete,
  };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const action = decideCaptureDetailShortcut(event, {
        enabled,
        busy,
        canCurate,
        layer: detectCaptureDetailShortcutLayer(),
        hasTextSelection: hasDocumentTextSelection(),
      });
      if (!action) return;
      event.preventDefault();
      if (action === "curate") handlers.current.onCurate();
      else if (action === "open-edit-details") handlers.current.onOpenEditDetails();
      else if (action === "close-edit-details") handlers.current.onCloseEditDetails();
      else if (action === "save-edit-details") handlers.current.onSaveEditDetails();
      else if (action === "open-add-term") handlers.current.onOpenAddTerm();
      else if (action === "close-add-term") handlers.current.onCloseAddTerm();
      else if (action === "open-delete") handlers.current.onOpenDelete();
      else handlers.current.onCloseDelete();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, enabled, canCurate]);
}
