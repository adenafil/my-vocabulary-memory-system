import { Question } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export function FieldHelp({ label, children }: { label: string; children: ReactNode }) {
  return <Popover>
    <PopoverTrigger asChild>
      <button type="button" aria-label={`About ${label}`} className="grid size-6 shrink-0 place-items-center rounded-full border-2 border-ink bg-card text-xs text-muted-foreground transition-colors hover:bg-primary hover:text-primary-foreground focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/30"><Question weight="bold" /></button>
    </PopoverTrigger>
    <PopoverContent side="top" align="start">{children}</PopoverContent>
  </Popover>;
}

export function HelpLabel({ htmlFor, label, help, children }: { htmlFor?: string; label: string; help: ReactNode; children: ReactNode }) {
  return <span className="flex items-center gap-1.5"><Label htmlFor={htmlFor}>{children}</Label><FieldHelp label={label}>{help}</FieldHelp></span>;
}
