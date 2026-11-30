import { useEffect } from "react";
import { decideGlobalShortcut, focusTermSearch, isDialogOpen } from "./shortcuts";

type GlobalShortcutsOptions = {
  helpOpen: boolean;
  onOpenHelp: () => void;
  onCloseHelp: () => void;
  onOpenArchive?: () => void;
};

export function useGlobalShortcuts({ helpOpen, onOpenHelp, onCloseHelp, onOpenArchive }: GlobalShortcutsOptions) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const action = decideGlobalShortcut(event, { helpOpen, dialogOpen: isDialogOpen() });
      if (action === "focus-search") {
        if (focusTermSearch()) event.preventDefault();
      } else if (action === "open-help") {
        event.preventDefault();
        onOpenHelp();
      } else if (action === "close-help") {
        event.preventDefault();
        onCloseHelp();
      } else if (action === "open-archive" && onOpenArchive) {
        event.preventDefault();
        onOpenArchive();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [helpOpen, onOpenHelp, onCloseHelp, onOpenArchive]);
}
