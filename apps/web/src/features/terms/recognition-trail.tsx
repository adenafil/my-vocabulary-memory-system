import { Fragment } from "react";
import { Sticker } from "@/components/ui/sticker";
import { recognitionTone } from "@/lib/tones";
import type { Recognition } from "@/types/api";

/** The recognition journey as a trail of stickers: unknown → familiar → … → known. */
export function RecognitionTrail({ sequence, className }: { sequence: Recognition[]; className?: string }) {
  if (sequence.length === 0) return <p className={className ? `${className} font-mono text-xs text-muted-foreground` : "font-mono text-xs text-muted-foreground"}>No recognition rated yet</p>;
  return <span className={`flex flex-wrap items-center gap-1.5 ${className ?? ""}`}>{sequence.map((value, index) => <Fragment key={index}>
    {index > 0 && <span aria-hidden className="font-mono text-xs text-muted-foreground">→</span>}
    <Sticker tone={recognitionTone(value)}>{value}</Sticker>
  </Fragment>)}</span>;
}
