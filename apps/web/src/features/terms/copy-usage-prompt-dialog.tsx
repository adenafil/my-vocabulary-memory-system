import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { copyTextToClipboard } from "@/lib/clipboard";
import { cn } from "@/lib/utils";
import {
  DEFAULT_USAGE_GLOSS_MODE,
  DEFAULT_USAGE_PROMPT_LEVEL,
  USAGE_GLOSS_MODES,
  USAGE_PROMPT_LEVELS,
  buildUsagePrompt,
  type UsageGlossMode,
  type UsagePromptInput,
  type UsagePromptLevel,
} from "./usage-prompt";
import { getStoredUsagePromptGloss, setStoredUsagePromptGloss } from "./usage-prompt-gloss";
import { getStoredUsagePromptLevel, setStoredUsagePromptLevel } from "./usage-prompt-level";

const LEVEL_LABELS: Record<UsagePromptLevel, string> = {
  a1: "A1",
  a2: "A2",
  b1: "B1",
  b2: "B2",
  c1: "C1",
  c2: "C2",
  mixed: "Mixed",
};

const LEVEL_SUMMARIES: Record<UsagePromptLevel, string> = {
  a1: "Very short, everyday phrases.",
  a2: "Simple sentences about familiar topics.",
  b1: "Everyday sentences with common vocabulary.",
  b2: "Clear, standard English with some complex sentences.",
  c1: "Fluent and nuanced with less common vocabulary.",
  c2: "Precise, idiomatic, near-native phrasing.",
  mixed: "Six sentences, one at each level from A1 to C2.",
};

const GLOSS_LABELS: Record<UsageGlossMode, string> = {
  off: "None",
  phrases: "Phrases",
  "phrases-and-words": "Phrases + words",
};

const GLOSS_SUMMARIES: Record<UsageGlossMode, string> = {
  off: "Sentence and translation only.",
  phrases: "Add Indonesian meanings for meaningful phrases.",
  "phrases-and-words": "Add phrase meanings and content-word meanings.",
};

export function CopyUsagePromptDialog({
  term,
  encounter,
  capture,
  otherEncounters,
  className,
}: UsagePromptInput & { className?: string }) {
  const [open, setOpen] = useState(false);
  const [level, setLevel] = useState<UsagePromptLevel>(DEFAULT_USAGE_PROMPT_LEVEL);
  const [glossMode, setGlossMode] = useState<UsageGlossMode>(DEFAULT_USAGE_GLOSS_MODE);
  const [copying, setCopying] = useState(false);
  const toastId = `usage-prompt-${encounter.id}`;
  const surface = encounter.surfaceForm?.trim() ?? "";
  const target = surface && surface.toLowerCase() !== term.canonicalForm.toLowerCase()
    ? `${term.canonicalForm} (${surface})`
    : term.canonicalForm;

  const changeOpen = (next: boolean) => {
    setOpen(next);
    if (next) {
      setLevel(getStoredUsagePromptLevel());
      setGlossMode(getStoredUsagePromptGloss());
    }
  };

  const chooseLevel = (next: UsagePromptLevel) => {
    setLevel(next);
    setStoredUsagePromptLevel(next);
  };

  const chooseGloss = (next: UsageGlossMode) => {
    setGlossMode(next);
    setStoredUsagePromptGloss(next);
  };

  const copyPrompt = async () => {
    setCopying(true);
    try {
      await copyTextToClipboard(buildUsagePrompt({
        term,
        encounter,
        capture,
        otherEncounters,
        level,
        glossMode,
      }));
      const glossNote = glossMode === "off"
        ? ""
        : glossMode === "phrases"
          ? " with phrase meanings"
          : " with phrase and word meanings";
      toast.success(
        `Usage prompt copied at ${level === "mixed" ? "mixed levels" : level.toUpperCase()}${glossNote}. Paste it into your AI chat.`,
        { id: toastId },
      );
      setOpen(false);
    } catch {
      toast.error("Could not copy the prompt. Try again.", { id: toastId });
    } finally {
      setCopying(false);
    }
  };

  return <Dialog open={open} onOpenChange={changeOpen}>
    <DialogTrigger asChild>
      <Button type="button" variant="secondary" size="sm" className={className} aria-label={`Copy usage prompt for ${target}`}>
        <Copy strokeWidth={2.25} /> Copy usage prompt
      </Button>
    </DialogTrigger>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Copy usage prompt</DialogTitle>
        <DialogDescription>Choose the CEFR level and how much meaning breakdown each example should include. The term and its sense stay the same.</DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-6">
        <fieldset className="min-w-0 border-0 p-0">
          <legend className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.14em] text-muted-foreground">Example level</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {USAGE_PROMPT_LEVELS.map(option => {
              const selected = option === level;
              const id = `usage-prompt-level-${encounter.id}-${option}`;
              return <label
                key={option}
                htmlFor={id}
                className={cn(
                  "flex cursor-pointer items-start gap-3 rounded-xl border-2 border-ink p-3 transition-colors focus-within:ring-4 focus-within:ring-ring/50",
                  selected ? "bg-primary text-primary-foreground" : "bg-card hover:bg-secondary",
                )}
              >
                <input
                  id={id}
                  type="radio"
                  name={`usage-prompt-level-${encounter.id}`}
                  value={option}
                  checked={selected}
                  onChange={() => chooseLevel(option)}
                  aria-label={LEVEL_LABELS[option]}
                  aria-describedby={`${id}-description`}
                  className="sr-only"
                />
                <span className={cn(
                  "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border-2 border-current",
                  selected && "bg-primary-foreground text-primary",
                )}>
                  {selected && <Check strokeWidth={2.25} className="size-3" />}
                </span>
                <span className="min-w-0">
                  <span className="block font-black">{LEVEL_LABELS[option]}</span>
                  <span
                    id={`${id}-description`}
                    className={cn("mt-0.5 block text-xs leading-relaxed", selected ? "text-primary-foreground/80" : "text-muted-foreground")}
                  >
                    {LEVEL_SUMMARIES[option]}
                  </span>
                </span>
              </label>;
            })}
          </div>
        </fieldset>

        <fieldset className="min-w-0 border-0 p-0">
          <legend className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.14em] text-muted-foreground">Meaning breakdown</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-3">
            {USAGE_GLOSS_MODES.map(option => {
              const selected = option === glossMode;
              const id = `usage-prompt-gloss-${encounter.id}-${option}`;
              return <label
                key={option}
                htmlFor={id}
                className={cn(
                  "flex cursor-pointer items-start gap-3 rounded-xl border-2 border-ink p-3 transition-colors focus-within:ring-4 focus-within:ring-ring/50",
                  selected ? "bg-primary text-primary-foreground" : "bg-card hover:bg-secondary",
                )}
              >
                <input
                  id={id}
                  type="radio"
                  name={`usage-prompt-gloss-${encounter.id}`}
                  value={option}
                  checked={selected}
                  onChange={() => chooseGloss(option)}
                  aria-label={GLOSS_LABELS[option]}
                  aria-describedby={`${id}-description`}
                  className="sr-only"
                />
                <span className={cn(
                  "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border-2 border-current",
                  selected && "bg-primary-foreground text-primary",
                )}>
                  {selected && <Check strokeWidth={2.25} className="size-3" />}
                </span>
                <span className="min-w-0">
                  <span className="block font-black">{GLOSS_LABELS[option]}</span>
                  <span
                    id={`${id}-description`}
                    className={cn("mt-0.5 block text-xs leading-relaxed", selected ? "text-primary-foreground/80" : "text-muted-foreground")}
                  >
                    {GLOSS_SUMMARIES[option]}
                  </span>
                </span>
              </label>;
            })}
          </div>
        </fieldset>
      </DialogBody>
      <DialogFooter>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <DialogClose asChild><Button type="button" variant="secondary">Cancel</Button></DialogClose>
          <Button type="button" disabled={copying} onClick={() => void copyPrompt()}>
            <Copy strokeWidth={2.25} /> {copying ? "Copying…" : "Copy prompt"}
          </Button>
        </div>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
