import { SpeakerHigh, SpeakerSimpleHigh } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { useSpeechSynthesis } from "./use-speech-synthesis";

/**
 * Speaker button that reads a term aloud in US English.
 * Renders nothing where the Web Speech API is unavailable, and never lets the
 * click reach a surrounding card link. On cards whose link stretches over the
 * whole card with an overlay, place it above that overlay via `className`
 * (the terms grid passes `relative z-10`).
 */
export function PronounceButton({ text, className }: { text: string; className?: string }) {
  const { supported, speaking, speak } = useSpeechSynthesis();
  if (!supported) return null;
  return <Button
    type="button"
    variant="secondary"
    size="icon"
    className={className}
    aria-label={`Play pronunciation of “${text}”`}
    title="Play pronunciation (US English)"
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
