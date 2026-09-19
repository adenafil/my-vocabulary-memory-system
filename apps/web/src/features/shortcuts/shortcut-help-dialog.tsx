import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const rows: Array<{ keys: string; action: string }> = [
  { keys: "/", action: "Focus term search" },
  { keys: "?", action: "Open this shortcut help" },
  { keys: "Esc", action: "Close this help" },
];

export function ShortcutHelpDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Keyboard shortcuts</DialogTitle>
        <DialogDescription>Shortcuts stay quiet while you are typing. Capture navigation shortcuts are not included in this release.</DialogDescription>
      </DialogHeader>
      <dl className="divide-y-2 divide-border border-y-2 border-border">
        {rows.map((row) => <div key={row.keys} className="flex items-center justify-between gap-4 py-3">
          <dt className="text-sm text-muted-foreground">{row.action}</dt>
          <dd><kbd className="border-2 border-ink bg-muted px-2 py-1 font-mono text-xs font-bold">{row.keys}</kbd></dd>
        </div>)}
      </dl>
    </DialogContent>
  </Dialog>;
}
