import { Pause, Play, SpeakerHigh } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useReadAloud } from "./use-read-aloud";

type CompactReadAloudButtonProps = {
  text: string;
  className?: string | undefined;
};

/**
 * An icon-only read-aloud control for cards in dense grids. It reads the same
 * English voice and remembered speed as the full ReadAloudButton, but keeps the
 * card tidy: one tap starts, a second pauses, a third resumes. Rendering is
 * skipped where the Web Speech API is unavailable or there is nothing to read.
 */
export function CompactReadAloudButton({ text, className }: CompactReadAloudButtonProps) {
  const { supported, status, play, pause, resume } = useReadAloud(text);

  if (!supported || !text.trim()) return null;

  const label = status === "playing"
    ? "Pause reading"
    : status === "paused"
      ? "Resume reading"
      : "Read capture aloud";
  const Icon = status === "playing" ? Pause : status === "paused" ? Play : SpeakerHigh;

  return <Button
    type="button"
    variant="secondary"
    size="iconSm"
    aria-label={label}
    title={label}
    onClick={status === "playing" ? pause : status === "paused" ? resume : play}
    className={cn(
      // after: extends the 36px circle to a comfortable 44px touch target.
      "relative rounded-full bg-card text-foreground after:absolute after:-inset-1 after:content-[''] hover:bg-sticker-lime/40",
      status !== "idle" && "bg-sticker-lime text-sticker-ink hover:bg-sticker-lime",
      className,
    )}
  >
    <Icon weight={status === "idle" ? "bold" : "fill"} aria-hidden />
  </Button>;
}
