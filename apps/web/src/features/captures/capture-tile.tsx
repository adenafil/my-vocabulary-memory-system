import { ImageSquare, TextAlignLeft } from "@phosphor-icons/react";
import { Link } from "react-router";
import { Sticker } from "@/components/ui/sticker";
import { markdownToPlainText } from "@/lib/markdown";
import { captureStatusLabel, captureStatusTone } from "@/lib/tones";
import { formatDate } from "@/lib/utils";
import type { Capture } from "@/types/api";

function textExcerpt(value: string, limit = 140) {
  const singleLine = value.replace(/\s+/g, " ").trim();
  return singleLine.length > limit ? `${singleLine.slice(0, limit).trimEnd()}…` : singleLine;
}

type CaptureTileProps = {
  capture: Capture;
  selected: boolean;
  selecting: boolean;
  onToggle: () => void;
  showSession?: boolean;
  search?: string;
  highlighted?: boolean;
  onOpen?: () => void;
};

export function CaptureTile({ capture, selected, selecting, onToggle, showSession = true, search = "", highlighted = false, onOpen }: CaptureTileProps) {
  const contextTitle = markdownToPlainText(capture.contextText ?? "");
  const title = capture.kind === "text"
    ? contextTitle || textExcerpt(capture.textContent) || "Uncurated encounter"
    : contextTitle || capture.originalFilename || "Uncurated encounter";
  const sessionLabel = showSession ? `${capture.sessionName || "No Session"} · ` : "";

  const content = <>
    <div className={`relative aspect-[16/10] overflow-hidden rounded-2xl border-2 border-ink ${selected ? "ring-4 ring-ring/60" : ""} shadow-hard`}>
      {capture.kind === "text"
        ? <div className="grid h-full place-items-center bg-sticker-ivory p-5 text-left text-sticker-ink"><div className="min-w-0"><Sticker tone="cyan"><TextAlignLeft weight="bold" /> Text</Sticker><p className="mt-3 line-clamp-4 text-sm font-bold leading-snug">{textExcerpt(capture.textContent, 220)}</p></div></div>
        : capture.imageUrl ? <img src={capture.imageUrl} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]" /> : <div className="grid h-full place-items-center bg-muted text-muted-foreground"><ImageSquare size={40} /></div>}
      <Sticker tone={selected ? "pink" : captureStatusTone(capture.status)} className="absolute right-2 top-2">{selected ? "Selected" : captureStatusLabel[capture.status]}</Sticker>
    </div>
    <div className="min-w-0 py-4">
      <p className="truncate font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">{sessionLabel}{formatDate(capture.uploadedAt)}</p>
      <h2 className="mt-1 truncate text-base font-bold tracking-[-0.02em]">{title}</h2>
    </div>
  </>;

  if (selecting) {
    return <button type="button" id={`capture-${capture.id}`} onClick={onToggle} aria-pressed={selected} className={`group block w-full min-w-0 rounded-xl border-t-2 pt-3 text-left transition-colors ${selected ? "border-ink bg-sticker-pink/15" : highlighted ? "border-ink bg-sticker-yellow/25" : "border-ink hover:bg-secondary/60"}`}>{content}</button>;
  }

  return <Link to={`/captures/${capture.id}${search}`} id={`capture-${capture.id}`} onClick={onOpen} className={`group block w-full min-w-0 rounded-xl border-t-2 pt-3 transition-colors ${highlighted ? "border-ink bg-sticker-yellow/25" : "border-ink hover:bg-secondary/60"}`}>{content}</Link>;
}
