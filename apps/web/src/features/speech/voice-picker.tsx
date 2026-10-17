import { Check, SpeakerHigh } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { getStoredVoiceURI, isSpeechSupported, listEnglishVoices, setStoredVoiceURI } from "./speech";
import { useSpeechSynthesis } from "./use-speech-synthesis";

/** Played when a voice is picked so the choice can be heard immediately. */
export const VOICE_SAMPLE_TEXT = "This is how your terms will sound.";

/**
 * Header control for choosing which installed English voice reads terms aloud.
 * The pick saves by voiceURI; "Automatic" keeps the best-US-English fallback,
 * and a saved voice that has gone missing falls back to Automatic too.
 */
export function VoicePicker() {
  const supported = isSpeechSupported();
  const { speak } = useSpeechSynthesis();
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => supported ? window.speechSynthesis.getVoices() : []);
  const [voicesReady, setVoicesReady] = useState(voices.length > 0);
  const [selectedURI, setSelectedURI] = useState<string | null>(getStoredVoiceURI);

  useEffect(() => {
    if (!supported) return;
    const synth = window.speechSynthesis;
    // getVoices() is often empty at first paint and fills in behind voiceschanged.
    const refreshVoices = () => {
      setVoices(synth.getVoices());
      setVoicesReady(true);
    };
    refreshVoices();
    synth.addEventListener("voiceschanged", refreshVoices);
    return () => synth.removeEventListener("voiceschanged", refreshVoices);
  }, [supported]);

  if (!supported) return null;

  const englishVoices = listEnglishVoices(voices);
  const selectionInstalled = selectedURI !== null && englishVoices.some(voice => voice.voiceURI === selectedURI);
  // Until the voice list arrives, trust the saved choice over a false "missing".
  const activeURI = selectedURI !== null && (selectionInstalled || !voicesReady) ? selectedURI : null;
  const selectionMissing = selectedURI !== null && englishVoices.length > 0 && !selectionInstalled;

  const choose = (voiceURI: string | null) => {
    setStoredVoiceURI(voiceURI);
    setSelectedURI(voiceURI);
    speak(VOICE_SAMPLE_TEXT);
  };

  return <Popover>
    <PopoverTrigger asChild>
      <Button variant="secondary" size="icon" aria-label="Pronunciation voice" title="Pronunciation voice"><SpeakerHigh weight="bold" /></Button>
    </PopoverTrigger>
    <PopoverContent align="end">
      <p className="font-black">Pronunciation voice</p>
      <p className="mt-1 text-xs text-muted-foreground">Terms are read in English. Pick the voice that sounds clearest — it plays a sample right away.</p>
      <div className="mt-3 space-y-1">
        <VoiceOption label="Automatic" hint="Best US English available" selected={activeURI === null} onSelect={() => choose(null)} />
        {englishVoices.map(voice => <VoiceOption key={voice.voiceURI} label={voice.name} hint={voice.lang} selected={activeURI === voice.voiceURI} onSelect={() => choose(voice.voiceURI)} />)}
      </div>
      {selectionMissing && <p className="mt-3 border-t-2 border-ink/15 pt-3 text-xs text-muted-foreground">Your saved voice is not installed right now — Automatic is used instead.</p>}
      {voicesReady && !englishVoices.length && <p className="mt-3 border-t-2 border-ink/15 pt-3 text-xs text-muted-foreground">No English voices are installed yet — Automatic keeps asking the browser for US English.</p>}
    </PopoverContent>
  </Popover>;
}

function VoiceOption({ label, hint, selected, onSelect }: { label: string; hint: string; selected: boolean; onSelect: () => void }) {
  return <button
    type="button"
    aria-pressed={selected}
    title={label}
    onClick={onSelect}
    className={`flex w-full items-center justify-between gap-2 rounded-lg border-2 px-2 py-2 text-left transition-colors ${selected ? "border-ink bg-sticker-lime/40" : "border-transparent hover:bg-secondary"}`}
  >
    <span className="min-w-0">
      <span className="block truncate text-sm font-bold">{label}</span>
      <span className="block font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{hint}</span>
    </span>
    {selected && <Check weight="bold" className="shrink-0" aria-hidden />}
  </button>;
}
