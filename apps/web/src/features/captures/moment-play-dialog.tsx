import { Play } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { resolveYouTubeMoment, type YouTubeMomentSource } from "./youtube-moment";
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

/**
 * A compact play trigger for surfaces that should not load a player inline,
 * such as term timelines and review cards.
 */
export function MomentPlayButton({ capture, label = "Play moment", variant = "secondary" }: MomentPlayButtonProps) {
  const moment = resolveYouTubeMoment(capture);
  if (!moment) return null;

  const title = capture.sourceTitle?.trim() || "YouTube video";
  const sourceLine = [title, capture.sourceDetail?.trim()].filter(Boolean).join(" · ");
  const cueCopy = moment.hasCueRange ? "The player starts at the saved subtitle cue." : "The player starts at the saved timestamp.";

  return <Dialog>
    <DialogTrigger asChild>
      <Button type="button" size="sm" variant={variant}>
        <Play weight="fill" /> {label}
      </Button>
    </DialogTrigger>
    <DialogContent className="w-[min(720px,calc(100%-2rem))]">
      <DialogHeader>
        <DialogTitle>Hear this moment.</DialogTitle>
        <DialogDescription>{capture.sourceTitle || capture.sourceDetail ? `${sourceLine} · ${cueCopy}` : cueCopy}</DialogDescription>
      </DialogHeader>
      <DialogBody>
        <YouTubeMomentPlayer
          moment={moment}
          posterUrl={capture.imageUrl}
          title={capture.sourceTitle}
          channel={capture.sourceDetail}
          contextText={capture.contextText}
          autoActivate
        />
        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">Loop the cue while you shadow the speaker. YouTube pauses embedded playback when you leave the app; open YouTube for background listening.</p>
      </DialogBody>
    </DialogContent>
  </Dialog>;
}
