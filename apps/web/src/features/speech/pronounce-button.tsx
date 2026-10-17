import { SpeakerHigh, SpeakerSimpleHigh } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { useSpeechSynthesis } from "./use-speech-synthesis";

/**
 * Speaker button that reads a term aloud in the voice chosen for the app.
 * Renders nothing where the Web Speech API is unavailable, and never lets the
 * click reach a surrounding card link. On cards whose link stretches over the
 * whole card with an overlay, place it above that overlay via `className`
 * (the terms grid passes `relative z-10`).
 * Kept a compact `iconSm` size so it sits quietly beside list text. Pass
 * `label` when one view shows the same text twice — for example a term and the
 * form shown — so the two buttons keep distinct accessible names.
 */
export function PronounceButton({ text, label, className }: { text: string; label?: string; className?: string }) {
  const { supported, speaking, speak } = useSpeechSynthesis();
  if (!supported) return null;
  return <Button
    type="button"
    variant="secondary"
    size="iconSm"
    className={className}
    aria-label={label ?? `Play pronunciation of “${text}”`}
    title="Play pronunciation"
    data-speaking={speaking ? "true" : undefined}
    onClick={event => {
      event.preventDefault();
      event.stopPropagation();
      speak(text);
    }}
  >
    {speaking ? <SpeakerSimpleHigh weight="fill" className="speaker-pulse" /> : <SpeakerHigh weight="bold" />}
  </Button>;
}
