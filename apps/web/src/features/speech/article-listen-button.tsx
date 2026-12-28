import { Headphones, LoaderCircle, Pause, Play, Square } from "lucide-react";
import { DEFAULT_SPEECH_WORDS_PER_MINUTE, estimateReadingMinutes } from "@/lib/reading-time";
import { useReadAloudPassage } from "./read-aloud-passage";
import { useReadAloud, type ReadAloudController } from "./use-read-aloud";

function ArticleListenContent({ text, className, reader }: { text: string; className?: string | undefined; reader: ReadAloudController }) {
  const { supported, status, starting, play, pause, resume, stop } = reader;
  if (!supported || !text.trim()) return null;
  const minutes = estimateReadingMinutes(text, DEFAULT_SPEECH_WORDS_PER_MINUTE);
  const pending = status === "playing" && starting;
  const label = pending ? "Starting…" : status === "playing" ? "Pause" : status === "paused" ? "Resume" : "Listen to this article";
  return <div className={className ? `article-listen ${className}` : "article-listen"}>
    <button
      type="button"
      onClick={status === "playing" ? pause : status === "paused" ? resume : play}
      aria-label={pending ? "Starting read aloud" : status === "playing" ? "Pause reading" : status === "paused" ? "Resume reading" : "Listen to this article"}
      aria-busy={pending || undefined}
      disabled={pending}
      data-starting={pending ? "true" : undefined}
    >
      {pending ? <LoaderCircle className="animate-spin" aria-hidden /> : status === "playing" ? <Pause fill="currentColor" aria-hidden /> : status === "paused" ? <Play fill="currentColor" aria-hidden /> : <Headphones aria-hidden />}
      {label}
    </button>
    {minutes > 0 && <span className="article-listen-duration"><span aria-hidden>· </span>{minutes} min</span>}
    {status !== "idle" && <button type="button" className="article-listen-stop" onClick={stop} aria-label="Stop reading"><Square fill="currentColor" aria-hidden /> Stop</button>}
  </div>;
}

function StandaloneArticleListenButton({ text, className }: { text: string; className?: string | undefined }) {
  const reader = useReadAloud(text);
  return <ArticleListenContent text={text} className={className} reader={reader} />;
}

/**
 * The "Listen to this article" cue on a Broadsheet story. It is deliberately
 * its own control: the shared ReadAloudButton carries the full speed picker,
 * while an article only needs play, pause, stop, and a reading-time estimate.
 * Inside a ReadAloudPassage it shares that story's reader with every other
 * listen control on the page.
 */
export function ArticleListenButton({ text, className }: { text: string; className?: string | undefined }) {
  const passage = useReadAloudPassage();
  if (passage) return <ArticleListenContent text={text} className={className} reader={passage} />;
  return <StandaloneArticleListenButton text={text} className={className} />;
}
