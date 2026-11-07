import { Check, Copy } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { copyTextToClipboard } from "@/lib/clipboard";
import type { Term, TimelineEncounter } from "@/types/api";
import { buildUsagePrompt } from "./usage-prompt";

export function CopyUsagePromptButton({
  term,
  encounter,
  encounters,
}: {
  term: Term;
  encounter: TimelineEncounter;
  encounters: TimelineEncounter[];
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);
  const toastId = `usage-prompt-${encounter.id}`;
  const surface = encounter.surfaceForm?.trim() ?? "";
  const target = surface && surface.toLowerCase() !== term.canonicalForm.toLowerCase()
    ? `${term.canonicalForm} (${surface})`
    : term.canonicalForm;
  const label = copied ? `Usage prompt copied for ${target}` : `Copy usage prompt for ${target}`;

  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  const copyPrompt = async () => {
    try {
      await copyTextToClipboard(buildUsagePrompt({
        term,
        encounter,
        capture: encounter.capture,
        otherEncounters: encounters,
      }));
      setCopied(true);
      toast.success("Usage prompt copied. Paste it into your AI chat.", { id: toastId });
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy the prompt. Try again.", { id: toastId });
    }
  };

  return <Button
    type="button"
    variant="secondary"
    size="sm"
    onClick={() => void copyPrompt()}
    aria-label={label}
    aria-live="polite"
  >
    {copied ? <><Check weight="bold" /> Copied</> : <><Copy weight="bold" /> Copy usage prompt</>}
  </Button>;
}
