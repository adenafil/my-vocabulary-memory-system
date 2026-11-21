import { Check, Copy } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { copyTextToClipboard } from "@/lib/clipboard";
import { DEFAULT_USAGE_PROMPT_LEVEL, buildUsagePrompt, type UsagePromptInput } from "./usage-prompt";

export function CopyUsagePromptButton({
  term,
  encounter,
  capture,
  otherEncounters = [],
  level = DEFAULT_USAGE_PROMPT_LEVEL,
  className,
}: UsagePromptInput & { className?: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);
  const toastId = `usage-prompt-${encounter.id}`;
  const surface = encounter.surfaceForm?.trim() ?? "";
  const target = surface && surface.toLowerCase() !== term.canonicalForm.toLowerCase()
    ? `${term.canonicalForm} (${surface})`
    : term.canonicalForm;
  const levelLabel = level === "mixed" ? "mixed levels" : level.toUpperCase();
  const label = copied
    ? `Usage prompt copied for ${target} at ${levelLabel}`
    : `Copy usage prompt for ${target} at ${levelLabel}`;

  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  const copyPrompt = async () => {
    try {
      await copyTextToClipboard(buildUsagePrompt({
        term,
        encounter,
        capture,
        otherEncounters,
        level,
      }));
      setCopied(true);
      toast.success(`Usage prompt copied at ${levelLabel}. Paste it into your AI chat.`, { id: toastId });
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
    className={className}
    onClick={() => void copyPrompt()}
    aria-label={label}
    aria-live="polite"
  >
    {copied ? <><Check weight="bold" /> Copied</> : <><Copy weight="bold" /> Copy usage prompt</>}
  </Button>;
}
