import { Headphones, Pause, Play, Stop } from "@phosphor-icons/react";
import { useReadAloud } from "./use-read-aloud";

function readingMinutes(text: string) {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 150));
}

/**
 * The "Listen to this article" cue on a Broadsheet story. It is deliberately
 * its own control: the shared ReadAloudButton carries the full speed picker,
 * while an article only needs play, pause, stop, and a reading-time estimate.
 */
export function ArticleListenButton({ text, className }: { text: string; className?: string }) {
  const { supported, status, play, pause, resume, stop } = useReadAloud(text);
  if (!supported || !text.trim()) return null;
  const label = status === "playing" ? "Pause" : status === "paused" ? "Resume" : "Listen to this article";
  return <div className={className ? `article-listen ${className}` : "article-listen"}>
    <button
      type="button"
      onClick={status === "playing" ? pause : status === "paused" ? resume : play}
      aria-label={status === "playing" ? "Pause reading" : status === "paused" ? "Resume reading" : "Listen to this article"}
    >
      {status === "playing" ? <Pause weight="fill" aria-hidden /> : status === "paused" ? <Play weight="fill" aria-hidden /> : <Headphones weight="bold" aria-hidden />}
      {label}
    </button>
    <span className="article-listen-duration"><span aria-hidden>· </span>{readingMinutes(text)} min</span>
    {status !== "idle" && <button type="button" className="article-listen-stop" onClick={stop} aria-label="Stop reading"><Stop weight="fill" aria-hidden /> Stop</button>}
  </div>;
}
