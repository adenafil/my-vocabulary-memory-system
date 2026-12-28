import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const baseRows: Array<{ keys: string; action: string }> = [
  { keys: "/", action: "Focus the page search" },
  { keys: "?", action: "Open this shortcut help" },
  { keys: "Esc", action: "Close this help" },
];

const captureDetailRows: Array<{ keys: string; action: string }> = [
  { keys: "⌘/Ctrl C", action: "Mark this capture curated" },
  { keys: "⌘/Ctrl E", action: "Edit curation details" },
  { keys: "⌘/Ctrl A", action: "Add a term to this capture" },
  { keys: "⌘/Ctrl D", action: "Delete this capture (asks first)" },
];

export function ShortcutHelpDialog({ open, onOpenChange, archiveSearch = false, captureDetail = false }: { open: boolean; onOpenChange: (open: boolean) => void; archiveSearch?: boolean; captureDetail?: boolean }) {
  const rows = captureDetail
    ? [...captureDetailRows, ...baseRows]
    : archiveSearch
      ? [{ keys: "⌘/Ctrl K", action: "Search the archive" }, ...baseRows]
      : baseRows;
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Keyboard shortcuts</DialogTitle>
        <DialogDescription>{captureDetail ? "Shortcuts stay quiet while you are typing or while a sheet, dialog, or menu is open. Delete always asks for confirmation." : archiveSearch ? "Shortcuts stay quiet while you are typing. Archive search and the page filter are separate: one crosses the paper, the other narrows the page." : "Shortcuts stay quiet while you are typing. Use the page search to narrow the current list."}</DialogDescription>
      </DialogHeader>
      <DialogBody>
        <dl className="divide-y-2 divide-border border-y-2 border-border">
          {rows.map((row) => <div key={row.keys} className="flex items-center justify-between gap-4 py-3">
            <dt className="text-sm text-muted-foreground">{row.action}</dt>
            <dd><kbd className="rounded border-2 border-border bg-muted px-2 py-1 font-mono text-xs font-bold">{row.keys}</kbd></dd>
          </div>)}
        </dl>
      </DialogBody>
    </DialogContent>
  </Dialog>;
}
