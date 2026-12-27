import { createContext, useContext, useEffect, useRef, type ReactNode } from "react";
import { useReadAloud, type ReadAloudController, type ReadAloudRange } from "./use-read-aloud";

const ReadAloudContext = createContext<ReadAloudController | null>(null);

/**
 * Shares one read-aloud session between a control and the passage it reads,
 * so the word being spoken can be highlighted in the visible text.
 */
export function ReadAloudPassage({ text, children }: { text: string; children: ReactNode }) {
  const reader = useReadAloud(text);
  return <ReadAloudContext.Provider value={reader}>{children}</ReadAloudContext.Provider>;
}

export function useReadAloudPassage(): ReadAloudController | null {
  return useContext(ReadAloudContext);
}

/** Renders the word being spoken with a visible mark. */
export function HighlightedText({ text, range }: { text: string; range: ReadAloudRange | null }) {
  const markRef = useRef<HTMLElement>(null);
  const validRange = range && range.start >= 0 && range.end > range.start && range.end <= text.length ? range : null;
  const start = validRange?.start ?? -1;
  const end = validRange?.end ?? -1;

  useEffect(() => {
    if (start < 0) return;
    const mark = markRef.current;
    if (mark && typeof mark.scrollIntoView === "function") {
      mark.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, [start, end]);

  if (!validRange) return <>{text}</>;
  return <>
    {text.slice(0, validRange.start)}
    <mark
      ref={markRef}
      data-read-aloud-highlight
      className="rounded-[0.15em] bg-sticker-yellow text-sticker-ink underline decoration-sticker-ink decoration-2 underline-offset-2 [box-decoration-break:clone]"
    >
      {text.slice(validRange.start, validRange.end)}
    </mark>
    {text.slice(validRange.end)}
  </>;
}

/** The passage text for a ReadAloudPassage, highlighting the spoken word. */
export function SpokenText({ text }: { text: string }) {
  const reader = useReadAloudPassage();
  return <HighlightedText text={text} range={reader?.spokenRange ?? null} />;
}
