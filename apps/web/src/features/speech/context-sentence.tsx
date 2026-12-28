import { Volume1, Volume2 } from "lucide-react";
import { useMemo } from "react";
import { Button } from "@/components/ui/button";
import { MarkdownText } from "@/components/ui/markdown-text";
import { markdownToPlainText } from "@/lib/markdown";
import { useReadAloud } from "./use-read-aloud";

/**
 * A markdown-rendered Context sentence with its "Play context sentence"
 * control. Reading happens in place so the spoken word can be highlighted
 * through the CSS Custom Highlight API without altering the rendered markup.
 * Single-word pronunciation buttons keep their own lighter behavior.
 */
export function ContextSentence({
  text,
  className,
  buttonClassName = "shrink-0",
}: {
  text: string;
  className?: string | undefined;
  buttonClassName?: string | undefined;
}) {
  const plainText = useMemo(() => markdownToPlainText(text), [text]);
  const { supported, status, starting, spokenRange, play, stop } = useReadAloud(plainText);
  const active = status !== "idle";
  const canPlay = supported && plainText.trim().length > 0;
  return <>
    <MarkdownText
      value={text}
      className={className}
      highlight={spokenRange && plainText ? { text: plainText, range: spokenRange } : undefined}
    />
    {canPlay && <Button
      type="button"
      variant="secondary"
      size="iconSm"
      className={buttonClassName}
      aria-label="Play context sentence"
      title={starting ? "Starting context sentence" : active ? "Stop context sentence" : "Play context sentence"}
      aria-pressed={active}
      aria-busy={starting || undefined}
      disabled={starting}
      data-starting={starting ? "true" : undefined}
      data-speaking={status === "playing" && !starting ? "true" : undefined}
      onClick={event => {
        event.preventDefault();
        event.stopPropagation();
        if (active) stop();
        else play();
      }}
    >
      {status === "playing" ? <Volume1 strokeWidth={2.5} className="speaker-pulse" /> : <Volume2 strokeWidth={2.25} />}
    </Button>}
  </>;
}
