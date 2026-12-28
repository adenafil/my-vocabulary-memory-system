import { useEffect, useRef } from "react";
import { isDialogOpen, isEditableTarget } from "@/features/shortcuts/shortcuts";

export type CaptureDetailShortcutAction = "curate" | "edit-details" | "add-term" | "delete";

const CAPTURE_SHORTCUT_KEYS = new Map<string, CaptureDetailShortcutAction>([
  ["c", "curate"],
  ["e", "edit-details"],
  ["a", "add-term"],
  ["d", "delete"],
]);

const CAPTURE_SHORTCUT_OVERLAY_SELECTOR = '[role="menu"], [role="listbox"]';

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
  /** False while the capture is unavailable or a capture mutation is pending. */
  enabled: boolean;
  /** False when the capture is already curated. */
  canCurate: boolean;
  /** Any sheet, dialog, alert dialog, native modal, menu, or listbox is open. */
  dialogOpen: boolean;
  /** A non-empty document selection should keep native Copy on Ctrl/Cmd+C. */
  hasTextSelection: boolean;
};

/**
 * Pure decision function for capture detail shortcuts.
 * Ctrl/Cmd+C curates, Ctrl/Cmd+E edits details, Ctrl/Cmd+A adds a term, and
 * Ctrl/Cmd+D opens delete confirmation. Shortcuts stay quiet while typing or
 * while another overlay owns the page.
 */
export function decideCaptureDetailShortcut(
  event: CaptureDetailShortcutEvent,
  context: CaptureDetailShortcutContext,
): CaptureDetailShortcutAction | null {
  if (!context.enabled || event.defaultPrevented || event.repeat || event.isComposing) return null;
  if (event.ctrlKey === event.metaKey || event.altKey || event.shiftKey) return null;
  if (isEditableTarget(event.target) || context.dialogOpen) return null;
  const action = CAPTURE_SHORTCUT_KEYS.get(event.key.toLowerCase());
  if (!action) return null;
  if (action === "curate" && (!context.canCurate || context.hasTextSelection)) return null;
  return action;
}

export function hasOpenCaptureShortcutOverlay(root: Document = document): boolean {
  return isDialogOpen(root) || root.querySelector(CAPTURE_SHORTCUT_OVERLAY_SELECTOR) !== null;
}

function hasDocumentTextSelection(): boolean {
  const selection = document.getSelection();
  return Boolean(selection && !selection.isCollapsed && selection.toString().length > 0);
}

type CaptureDetailShortcutsOptions = {
  enabled: boolean;
  canCurate: boolean;
  onCurate: () => void;
  onEditDetails: () => void;
  onAddTerm: () => void;
  onDelete: () => void;
};

/** Wires the capture detail shortcut contract to the page's existing actions. */
export function useCaptureDetailShortcuts({ enabled, canCurate, onCurate, onEditDetails, onAddTerm, onDelete }: CaptureDetailShortcutsOptions) {
  const handlers = useRef({ onCurate, onEditDetails, onAddTerm, onDelete });
  handlers.current = { onCurate, onEditDetails, onAddTerm, onDelete };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const action = decideCaptureDetailShortcut(event, {
        enabled,
        canCurate,
        dialogOpen: hasOpenCaptureShortcutOverlay(),
        hasTextSelection: hasDocumentTextSelection(),
      });
      if (!action) return;
      event.preventDefault();
      if (action === "curate") handlers.current.onCurate();
      else if (action === "edit-details") handlers.current.onEditDetails();
      else if (action === "add-term") handlers.current.onAddTerm();
      else handlers.current.onDelete();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled, canCurate]);
}
