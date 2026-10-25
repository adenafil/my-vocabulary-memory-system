import type { ReactNode } from "react";
import { InfoHint } from "@/components/ui/info-hint";
import { GLOSSARY, type GlossaryTermId } from "@/features/stats/glossary";
import { cn } from "@/lib/utils";

/** A glossary hint dot for a stats term. */
export function StatsHint({ term, className }: { term: GlossaryTermId; className?: string }) {
  const entry = GLOSSARY[term];
  return <InfoHint title={entry.title} className={className}>{entry.body}</InfoHint>;
}

/** A label followed by its hint dot, for headings and definition lists. */
export function StatsLabel({ term, children, className }: { term: GlossaryTermId; children: ReactNode; className?: string }) {
  return <span className={cn("inline-flex min-w-0 items-center gap-1.5 align-middle", className)}>{children}<StatsHint term={term} /></span>;
}
