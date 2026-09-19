import { ImageSquare } from "@phosphor-icons/react";
import { Link } from "react-router";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/utils";
import type { Capture } from "@/types/api";

type CaptureTileProps = {
  capture: Capture;
  selected: boolean;
  selecting: boolean;
  onToggle: () => void;
  showSession?: boolean;
  search?: string;
};

export function CaptureTile({ capture, selected, selecting, onToggle, showSession = true, search = "" }: CaptureTileProps) {
  const title = capture.contextText || capture.originalFilename || "Uncurated encounter";
  const sessionLabel = showSession ? `${capture.sessionName || "No Session"} · ` : "";

  const content = <>
    <div className={`relative aspect-[16/10] overflow-hidden border-2 ${selected ? "border-primary bg-primary/10" : "border-ink bg-muted"} shadow-hard`}>
      {capture.thumbnailUrl ? <img src={capture.thumbnailUrl} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]" /> : <div className="grid h-full place-items-center text-muted-foreground"><ImageSquare size={40} /></div>}
      <Badge className="absolute right-2 top-2">{selected ? "Selected" : capture.status.replace("_", " ")}</Badge>
    </div>
    <div className="min-w-0 py-4">
      <p className="truncate font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">{sessionLabel}{formatDate(capture.uploadedAt)}</p>
      <h2 className="mt-1 truncate text-base font-bold tracking-[-0.02em]">{title}</h2>
    </div>
  </>;

  if (selecting) {
    return <button type="button" onClick={onToggle} aria-pressed={selected} className={`group block w-full min-w-0 border-t-2 pt-3 text-left ${selected ? "border-primary bg-primary/10" : "border-ink"}`}>{content}</button>;
  }

  return <Link to={`/captures/${capture.id}${search}`} className="group block w-full min-w-0 border-t-2 border-ink pt-3">{content}</Link>;
}
