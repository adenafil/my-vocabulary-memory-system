import { Check, Pause, Play, Volume1, Volume2, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { READ_ALOUD_RATES, type ReadAloudRate } from "./speech";
import { useReadAloudPassage } from "./read-aloud-passage";
import { useReadAloud, type ReadAloudController } from "./use-read-aloud";

function formatRate(rate: ReadAloudRate): string {
  return `${rate}×`;
}

function ReadAloudControls({ reader, className }: { reader: ReadAloudController; className?: string | undefined }) {
  const { supported, hasText, status, starting, rate, play, pause, resume, stop, changeRate } = reader;
  if (!supported || !hasText) return null;
  const controlClassName = "border-transparent text-sticker-ink hover:border-sticker-ink/20 hover:bg-sticker-ink/10";
  return <div className={cn("flex flex-wrap items-center gap-2", className)}>
    {status === "idle" && <Button type="button" variant="ivory" size="sm" onClick={play}><Volume2 strokeWidth={2.25} /> Read aloud</Button>}
    {status === "playing" && starting && <Button type="button" variant="ivory" size="sm" disabled aria-busy="true" data-starting="true"><Volume1 strokeWidth={2.5} className="speaker-pulse" /> Starting…</Button>}
    {status === "playing" && !starting && <Button type="button" variant="ivory" size="sm" onClick={pause}><Pause fill="currentColor" /> Pause</Button>}
    {status === "paused" && <Button type="button" variant="ivory" size="sm" onClick={resume}><Play fill="currentColor" /> Resume</Button>}
    {status !== "idle" && <Button type="button" variant="ghost" size="sm" className={controlClassName} onClick={stop}><Square fill="currentColor" /> Stop</Button>}
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className={cn(controlClassName, "px-2 font-mono text-[0.6875rem]")}
          aria-label={`Reading speed ${formatRate(rate)}`}
          title="Reading speed"
        >
          {formatRate(rate)}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-56 p-3">
        <p className="font-black">Reading speed</p>
        <p className="mt-1 text-xs text-muted-foreground">Changes apply from the sentence being read.</p>
        <div className="mt-3 space-y-1" role="group" aria-label="Reading speed">
          {READ_ALOUD_RATES.map(value => <button
            key={value}
            type="button"
            aria-pressed={value === rate}
            onClick={() => changeRate(value)}
            className={`flex w-full items-center justify-between gap-2 rounded-lg border-2 px-2 py-2 text-left transition-colors ${value === rate ? "border-ink bg-sticker-lime/40" : "border-transparent hover:bg-secondary"}`}
          >
            <span className="font-mono text-xs font-bold">{formatRate(value)}</span>
            {value === rate && <Check strokeWidth={2.25} className="shrink-0" aria-hidden />}
          </button>)}
        </div>
      </PopoverContent>
    </Popover>
  </div>;
}

function StandaloneReadAloudButton({ text, className }: { text: string; className?: string | undefined }) {
  const reader = useReadAloud(text);
  return <ReadAloudControls reader={reader} className={className} />;
}

/**
 * Reads a text capture aloud with the app's English pronunciation voice.
 * Offers pause, resume, stop, and a remembered reading speed. Renders nothing
 * where the Web Speech API is unavailable or the passage is empty.
 *
 * Inside a ReadAloudPassage, it shares that passage's reader so the visible
 * text can highlight the word being spoken.
 */
export function ReadAloudButton({ text = "", className }: { text?: string | undefined; className?: string | undefined }) {
  const passage = useReadAloudPassage();
  if (passage) return <ReadAloudControls reader={passage} className={className} />;
  return <StandaloneReadAloudButton text={text} className={className} />;
}
