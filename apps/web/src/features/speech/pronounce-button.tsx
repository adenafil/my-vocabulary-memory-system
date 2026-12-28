import { Volume2, Volume1 } from "lucide-react";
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
  const { supported, speaking, starting, speak } = useSpeechSynthesis();
  if (!supported) return null;
  return <Button
    type="button"
    variant="secondary"
    size="iconSm"
    className={className}
    aria-label={label ?? `Play pronunciation of “${text}”`}
    aria-busy={starting || undefined}
    title="Play pronunciation"
    data-speaking={speaking ? "true" : undefined}
    data-starting={starting ? "true" : undefined}
    onClick={event => {
      event.preventDefault();
      event.stopPropagation();
      speak(text);
    }}
  >
    {starting || speaking ? <Volume1 strokeWidth={2.5} className="speaker-pulse" /> : <Volume2 strokeWidth={2.25} />}
  </Button>;
}
