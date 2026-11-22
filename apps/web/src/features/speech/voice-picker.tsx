import { Check, SpeakerHigh } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { getStoredVoiceURI, isSpeechSupported, listEnglishVoices, setStoredVoiceURI } from "./speech";
import { useSpeechSynthesis } from "./use-speech-synthesis";

/** Played when a voice is picked so the choice can be heard immediately. */
export const VOICE_SAMPLE_TEXT = "This is how your terms will sound.";

/**
 * Chooses which installed English voice reads terms aloud. The pick saves by
 * voiceURI; "Automatic" keeps the best-US-English fallback, and a saved voice
 * that has gone missing falls back to Automatic too.
 */
export function VoiceSettings({ scroll = false }: { scroll?: boolean }) {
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

  if (!supported) {
    return <p className="text-sm leading-relaxed text-muted-foreground">This browser does not support speech synthesis. Pronunciation controls stay hidden here.</p>;
  }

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

  return <>
    <p className="text-sm leading-relaxed text-muted-foreground">Terms and text captures are read in English. Pick the voice that sounds clearest — it plays a sample right away.</p>
    <div className={`${scroll ? "min-h-0 flex-1 overflow-y-auto overscroll-contain" : ""} mt-3 space-y-1`} role="group" aria-label="Installed English voices">
      <VoiceOption label="Automatic" hint="Best US English available" selected={activeURI === null} onSelect={() => choose(null)} />
      {englishVoices.map(voice => <VoiceOption key={voice.voiceURI} label={voice.name} hint={voice.lang} selected={activeURI === voice.voiceURI} onSelect={() => choose(voice.voiceURI)} />)}
    </div>
    {(selectionMissing || (voicesReady && !englishVoices.length)) && <div className="mt-3 border-t-2 border-ink/15 pt-3">
      {selectionMissing && <p className="text-xs text-muted-foreground">Your saved voice is not installed right now — Automatic is used instead.</p>}
      {voicesReady && !englishVoices.length && <p className="text-xs text-muted-foreground">No English voices are installed yet — Automatic keeps asking the browser for US English.</p>}
    </div>}
  </>;
}

/** Header control for the pronunciation voice panel. */
export function VoicePicker() {
  if (!isSpeechSupported()) return null;
  return <Popover>
    <PopoverTrigger asChild>
      <Button variant="ghost" size="icon" className="app-action" aria-label="Pronunciation voice" title="Pronunciation voice"><SpeakerHigh weight="bold" /></Button>
    </PopoverTrigger>
    <PopoverContent align="end" className="flex max-h-[min(var(--radix-popover-content-available-height,70dvh),70dvh)] w-[min(360px,calc(100vw-2rem))] flex-col overflow-hidden p-0">
      <div className="shrink-0 px-4 pb-3 pt-4">
        <p className="font-black">Pronunciation voice</p>
        <p className="mt-1 text-xs text-muted-foreground">Terms and text captures are read in English. Pick the voice that sounds clearest — it plays a sample right away.</p>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-t-2 border-ink/15 px-3 py-2">
        <VoiceSettings scroll />
      </div>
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
      <span className="block font-mono text-[0.6875rem] uppercase tracking-wider text-muted-foreground">{hint}</span>
    </span>
    {selected && <Check weight="bold" className="shrink-0" aria-hidden />}
  </button>;
}
