import { ImageSquare, TextAlignLeft } from "@phosphor-icons/react";
import { Link } from "react-router";
import { Badge } from "@/components/ui/badge";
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
  const title = capture.kind === "text"
    ? capture.contextText || textExcerpt(capture.textContent) || "Uncurated encounter"
    : capture.contextText || capture.originalFilename || "Uncurated encounter";
  const sessionLabel = showSession ? `${capture.sessionName || "No Session"} · ` : "";

  const content = <>
    <div className={`relative aspect-[16/10] overflow-hidden border-2 ${selected ? "border-primary bg-primary/10" : "border-ink bg-muted"} shadow-hard`}>
      {capture.kind === "text"
        ? <div className="grid h-full place-items-center bg-card p-5 text-left"><div className="min-w-0"><p className="flex items-center gap-2 font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-primary"><TextAlignLeft weight="bold" /> Text</p><p className="mt-2 line-clamp-4 text-sm font-bold leading-snug">{textExcerpt(capture.textContent, 220)}</p></div></div>
        : capture.thumbnailUrl ? <img src={capture.thumbnailUrl} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]" /> : <div className="grid h-full place-items-center text-muted-foreground"><ImageSquare size={40} /></div>}
      <Badge className="absolute right-2 top-2">{selected ? "Selected" : capture.status.replace("_", " ")}</Badge>
    </div>
    <div className="min-w-0 py-4">
      <p className="truncate font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">{sessionLabel}{formatDate(capture.uploadedAt)}</p>
      <h2 className="mt-1 truncate text-base font-bold tracking-[-0.02em]">{title}</h2>
    </div>
  </>;

  if (selecting) {
    return <button type="button" id={`capture-${capture.id}`} onClick={onToggle} aria-pressed={selected} className={`group block w-full min-w-0 border-t-2 pt-3 text-left ${selected || highlighted ? "border-primary bg-primary/10" : "border-ink"}`}>{content}</button>;
  }

  return <Link to={`/captures/${capture.id}${search}`} id={`capture-${capture.id}`} onClick={onOpen} className={`group block w-full min-w-0 border-t-2 pt-3 ${highlighted ? "border-primary bg-primary/10 shadow-hard-lg" : "border-ink"}`}>{content}</Link>;
}
