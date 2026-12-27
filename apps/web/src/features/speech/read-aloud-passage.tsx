import { createContext, useContext, useEffect, useRef, type ReactNode } from "react";
import { MarkdownText } from "@/components/ui/markdown-text";
import { scrollElementIntoViewIfNeeded } from "@/lib/highlight-scroll";
import { toSegmentRange } from "./speech-text";
import { useReadAloud, type ReadAloudController, type ReadAloudRange } from "./use-read-aloud";

const ReadAloudContext = createContext<ReadAloudController | null>(null);

export function ReadAloudProvider({ reader, children }: { reader: ReadAloudController; children: ReactNode }) {
  return <ReadAloudContext.Provider value={reader}>{children}</ReadAloudContext.Provider>;
}

/**
 * Shares one read-aloud session between a control and the passage it reads,
 * so the word being spoken can be highlighted in the visible text.
 */
export function ReadAloudPassage({ text, children }: { text: string; children: ReactNode }) {
  const reader = useReadAloud(text);
  return <ReadAloudProvider reader={reader}>{children}</ReadAloudProvider>;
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
    scrollElementIntoViewIfNeeded(markRef.current);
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

/**
 * The passage text for a ReadAloudPassage, highlighting the spoken word.
 * `start` places a text segment inside a longer spoken passage.
 */
export function SpokenText({ text, start: segmentStart = 0 }: { text: string; start?: number }) {
  const reader = useReadAloudPassage();
  const range = reader ? toSegmentRange(reader.spokenRange, segmentStart, text.length) : null;
  return <HighlightedText text={text} range={range} />;
}

/**
 * Markdown-rendered text inside a shared spoken passage. The highlight is
 * drawn with the CSS Custom Highlight API so markdown formatting stays intact.
 */
export function HighlightedMarkdown({ markdown, text, range, className, fallback }: {
  markdown: string | null | undefined;
  text: string;
  range: ReadAloudRange | null;
  className?: string | undefined;
  fallback?: ReactNode;
}) {
  return <MarkdownText
    value={markdown}
    className={className}
    fallback={fallback}
    highlight={range ? { text, range } : undefined}
  />;
}

/** Spoken markdown segment of a ReadAloudPassage, highlighting the spoken word. */
export function SpokenMarkdown({ markdown, text, start: segmentStart = 0, className, fallback }: {
  markdown: string | null | undefined;
  text: string;
  start?: number;
  className?: string | undefined;
  fallback?: ReactNode;
}) {
  const reader = useReadAloudPassage();
  const range = reader ? toSegmentRange(reader.spokenRange, segmentStart, text.length) : null;
  return <HighlightedMarkdown markdown={markdown} text={text} range={range} className={className} fallback={fallback} />;
}
