import { Repeat, SpeakerHigh, SpeakerSimpleHigh } from "@phosphor-icons/react";
import { useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { markdownToPlainText } from "@/lib/markdown";
import { cn } from "@/lib/utils";
import { getLoopingSpeech, subscribeToLoopingSpeech, toggleLoopingSpeech } from "./looping-speech-session";
import { isSpeechSupported } from "./speech";

type LoopContextButtonProps = {
  /** The Capture whose Context is read; two surfaces for one Capture stay in sync. */
  captureId: string;
  /** Context text. Markdown is stripped before it reaches the reader. */
  text: string;
  label?: string;
  className?: string;
  /** Cards keep the control quiet until hover or keyboard focus. */
  revealOnHover?: boolean;
};

/**
 * Toggles continuous reading of a Capture's Context. It shares the looping
 * reader with every other surface, so starting it here stops a card reader and
 * the button stays in its active state across the Inbox, a Session, and detail.
 */
export function LoopContextButton({ captureId, text, label = "context", className, revealOnHover = false }: LoopContextButtonProps) {
  const active = useSyncExternalStore(subscribeToLoopingSpeech, getLoopingSpeech, () => null);
  const supported = isSpeechSupported();
  const plainText = markdownToPlainText(text).trim();
  if (!supported || !plainText) return null;

  const looping = active?.id === captureId;
  const accessibleName = looping ? `Stop looping ${label}` : `Loop ${label} aloud`;
  return <Button
    type="button"
    variant="secondary"
    size="iconSm"
    aria-label={accessibleName}
    aria-pressed={looping}
    title={accessibleName}
    className={cn(
      // after: extends the 36px circle to a comfortable 44px touch target.
      "relative rounded-full bg-card text-foreground after:absolute after:-inset-1 after:content-[''] hover:bg-sticker-lime/40",
      looping && "bg-sticker-lime text-sticker-ink hover:bg-sticker-lime",
      // Hover only reveals the control on pointer devices; touch devices keep
      // it visible, and an active loop must always stay reachable to stop.
      revealOnHover && !looping && "transition-opacity duration-150 motion-reduce:transition-none [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:opacity-100",
      className,
    )}
    onClick={event => {
      event.preventDefault();
      event.stopPropagation();
      toggleLoopingSpeech({ id: captureId, text: plainText });
    }}
  >
    {looping
      ? <SpeakerSimpleHigh weight="fill" className="speaker-pulse" aria-hidden />
      : <SpeakerHigh weight="bold" aria-hidden />}
    <Repeat size={9} weight="bold" aria-hidden className="absolute -bottom-0.5 -right-0.5" />
  </Button>;
}
