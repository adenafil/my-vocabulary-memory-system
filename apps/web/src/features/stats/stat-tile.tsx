import type { ReactNode } from "react";
import type { GlossaryTermId } from "@/features/stats/glossary";
import { StatsHint } from "@/features/stats/stats-hint";
import { cn } from "@/lib/utils";

export type StatTileTone = "plain" | "up" | "down" | "accent";

const TONE_CLASS: Record<StatTileTone, string> = {
  plain: "bg-muted/20",
  up: "bg-sticker-lime/30",
  down: "bg-destructive/10",
  accent: "bg-sticker-yellow text-sticker-ink",
};

/** One metric tile used by every stats panel, so labels and values stay aligned. */
export function StatTile({
  label,
  value,
  hint,
  term,
  tone = "plain",
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  term?: GlossaryTermId;
  tone?: StatTileTone;
  className?: string;
}) {
  const accent = tone === "accent";
  return <div data-stat-tile className={cn("min-w-0 rounded-xl border-2 border-ink p-3", TONE_CLASS[tone], className)}>
    <dt className={cn("flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 font-mono text-[0.6875rem] font-bold uppercase tracking-[0.1em]", accent ? "text-current/70" : "text-muted-foreground")}>
      <span className="min-w-0">{label}</span>
      {term ? <StatsHint term={term} /> : null}
    </dt>
    <dd className={cn("mt-1 text-2xl font-black leading-none tracking-[-0.02em]", accent && "text-sticker-ink")}>{value}</dd>
    {hint ? <div className={cn("mt-2 text-[0.6875rem] leading-snug", accent ? "text-current/80" : "text-muted-foreground")}>{hint}</div> : null}
  </div>;
}
