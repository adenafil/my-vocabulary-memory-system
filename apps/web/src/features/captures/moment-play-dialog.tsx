import { Play } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { resolveYouTubeMoment, youtubeThumbnailUrl, type YouTubeMomentSource } from "./youtube-moment";
import { YouTubeMomentPlayer } from "./youtube-moment-player";

type MomentPlayButtonProps = {
  capture: YouTubeMomentSource & {
    sourceTitle?: string | null | undefined;
    sourceDetail?: string | null | undefined;
    imageUrl?: string | null | undefined;
    contextText?: string | null | undefined;
  };
  label?: string;
  variant?: "secondary" | "ghost" | "outline";
};

type MomentPlayCapture = MomentPlayButtonProps["capture"];

function MomentPlayDialogContent({ capture }: { capture: MomentPlayCapture }) {
  const moment = resolveYouTubeMoment(capture);
  if (!moment) return null;

  const title = capture.sourceTitle?.trim() || "YouTube video";
  const sourceLine = [title, capture.sourceDetail?.trim()].filter(Boolean).join(" · ");
  const cueCopy = moment.hasCueRange ? "The player starts at the saved subtitle cue." : "The player starts at the saved timestamp.";
  const posterUrl = capture.imageUrl ?? youtubeThumbnailUrl(moment, "maxresdefault");
  const posterFallbackUrl = capture.imageUrl ? null : youtubeThumbnailUrl(moment);
  const posterFit = capture.imageUrl ? "contain" as const : "cover" as const;

  return <DialogContent className="w-[min(720px,calc(100%-2rem))]">
    <DialogHeader>
      <DialogTitle>Hear this moment.</DialogTitle>
      <DialogDescription>{capture.sourceTitle || capture.sourceDetail ? `${sourceLine} · ${cueCopy}` : cueCopy}</DialogDescription>
    </DialogHeader>
    <DialogBody>
      <YouTubeMomentPlayer
        moment={moment}
        posterUrl={posterUrl}
        posterFallbackUrl={posterFallbackUrl}
        posterFit={posterFit}
        title={capture.sourceTitle}
        channel={capture.sourceDetail}
        contextText={capture.contextText}
        autoActivate
      />
      <p className="mt-3 text-xs leading-relaxed text-muted-foreground">Loop the cue while you shadow the speaker. YouTube pauses embedded playback when you leave the app; open YouTube for background listening.</p>
    </DialogBody>
  </DialogContent>;
}

/** Controlled version for menus and sheets that trigger playback from outside the dialog. */
export function MomentPlayDialog({ capture, open, onOpenChange }: { capture: MomentPlayCapture; open: boolean; onOpenChange: (open: boolean) => void }) {
  if (!resolveYouTubeMoment(capture)) return null;

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <MomentPlayDialogContent capture={capture} />
  </Dialog>;
}

/**
 * A compact play trigger for surfaces that should not load a player inline,
 * such as term timelines and review cards.
 */
export function MomentPlayButton({ capture, label = "Play moment", variant = "secondary" }: MomentPlayButtonProps) {
  if (!resolveYouTubeMoment(capture)) return null;

  return <Dialog>
    <DialogTrigger asChild>
      <Button type="button" size="sm" variant={variant}>
        <Play weight="fill" /> {label}
      </Button>
    </DialogTrigger>
    <MomentPlayDialogContent capture={capture} />
  </Dialog>;
}
