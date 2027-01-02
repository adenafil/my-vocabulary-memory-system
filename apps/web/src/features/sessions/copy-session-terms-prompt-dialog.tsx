import { useQuery } from "@tanstack/react-query";
import { Check, Copy } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SwitchRow } from "@/components/ui/switch-row";
import {
  DEFAULT_USAGE_PROMPT_LEVEL,
  USAGE_PROMPT_LEVELS,
  type UsagePromptLevel,
} from "@/features/terms/usage-prompt";
import { getStoredUsagePromptLevel, setStoredUsagePromptLevel } from "@/features/terms/usage-prompt-level";
import {
  USAGE_PROMPT_LEVEL_LABELS,
  USAGE_PROMPT_LEVEL_SUMMARIES,
} from "@/features/terms/usage-prompt-level-options";
import { copyTextToClipboard } from "@/lib/clipboard";
import { cn } from "@/lib/utils";
import { listAllSessionTerms } from "./session-api";
import {
  DEFAULT_SESSION_ESSAY_LEVEL,
  DEFAULT_SESSION_PROMPT_ESSAY_LENGTH,
  DEFAULT_SESSION_PROMPT_MODE,
  SESSION_PROMPT_ESSAY_LENGTHS,
  SESSION_PROMPT_ESSAY_LENGTH_WORDS,
  SESSION_PROMPT_MODES,
  buildSessionTermsPrompt,
  collectSessionPromptTerms,
  type SessionPromptEssayLength,
  type SessionPromptMode,
  type SessionPromptScope,
} from "./session-terms-prompt";

const ESSAY_LENGTH_LABELS: Record<SessionPromptEssayLength, string> = {
  short: `Short (${SESSION_PROMPT_ESSAY_LENGTH_WORDS.short})`,
  medium: `Medium (${SESSION_PROMPT_ESSAY_LENGTH_WORDS.medium})`,
  long: `Long (${SESSION_PROMPT_ESSAY_LENGTH_WORDS.long})`,
};

const MODE_LABELS: Record<SessionPromptMode, string> = {
  essay: "Essay",
  sentences: "Sentences",
};

const MODE_SUMMARIES: Record<SessionPromptMode, string> = {
  essay: "One connected essay that uses every term.",
  sentences: "One new example sentence per term.",
};

const MIXED_SENTENCE_SUMMARY = "One sentence per term, spread across A1 to C2.";

function levelSummary(level: UsagePromptLevel, mode: SessionPromptMode): string {
  if (level === "mixed" && mode === "sentences") return MIXED_SENTENCE_SUMMARY;
  return USAGE_PROMPT_LEVEL_SUMMARIES[level];
}

type PromptOptionCardProps = {
  id: string;
  name: string;
  value: string;
  checked: boolean;
  onChange: (value: string) => void;
  label: string;
  summary: string;
  ariaLabel?: string;
};

function PromptOptionCard({ id, name, value, checked, onChange, label, summary, ariaLabel }: PromptOptionCardProps) {
  return <label
    htmlFor={id}
    className={cn(
      "flex cursor-pointer items-start gap-3 rounded-xl border-2 border-ink p-3 transition-colors focus-within:ring-4 focus-within:ring-ring/50",
      checked ? "bg-primary text-primary-foreground" : "bg-card hover:bg-secondary",
    )}
  >
    <input
      id={id}
      type="radio"
      name={name}
      value={value}
      checked={checked}
      onChange={() => onChange(value)}
      aria-label={ariaLabel ?? label}
      aria-describedby={`${id}-description`}
      className="sr-only"
    />
    <span className={cn(
      "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border-2 border-current",
      checked && "bg-primary-foreground text-primary",
    )}>
      {checked && <Check strokeWidth={2.25} className="size-3" />}
    </span>
    <span className="min-w-0">
      <span className="block font-black">{label}</span>
      <span
        id={`${id}-description`}
        className={cn("mt-0.5 block text-xs leading-relaxed", checked ? "text-primary-foreground/80" : "text-muted-foreground")}
      >
        {summary}
      </span>
    </span>
  </label>;
}

export type CopySessionTermsPromptDialogProps = {
  sessionId: string;
  sessionHeading?: string | null;
  searchQuery?: string;
  className?: string;
};

export function CopySessionTermsPromptDialog({
  sessionId,
  sessionHeading,
  searchQuery,
  className,
}: CopySessionTermsPromptDialogProps) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<SessionPromptMode>(DEFAULT_SESSION_PROMPT_MODE);
  const [scope, setScope] = useState<SessionPromptScope>("all");
  const [level, setLevel] = useState<UsagePromptLevel>(DEFAULT_USAGE_PROMPT_LEVEL);
  const [essayTopic, setEssayTopic] = useState("");
  const [essayLength, setEssayLength] = useState<SessionPromptEssayLength>(DEFAULT_SESSION_PROMPT_ESSAY_LENGTH);
  const [includeTranslation, setIncludeTranslation] = useState(true);
  const [copying, setCopying] = useState(false);
  const queryText = searchQuery?.trim() ?? "";
  const effectiveScope: SessionPromptScope = queryText ? scope : "all";
  const toastId = `session-ai-prompt-${sessionId}`;

  const termsQuery = useQuery({
    queryKey: ["session-prompt-terms", sessionId, effectiveScope, effectiveScope === "search" ? queryText : ""],
    queryFn: ({ signal }) => listAllSessionTerms({
      sessionId,
      ...(effectiveScope === "search" && queryText ? { query: queryText } : {}),
      signal,
    }),
    enabled: open && Boolean(sessionId),
    retry: false,
    staleTime: 30_000,
  });
  const terms = useMemo(() => collectSessionPromptTerms(termsQuery.data ?? []), [termsQuery.data]);

  const changeOpen = (next: boolean) => {
    setOpen(next);
    if (!next) return;
    const remembered = getStoredUsagePromptLevel();
    setMode(DEFAULT_SESSION_PROMPT_MODE);
    setScope(queryText ? "search" : "all");
    setLevel(remembered === "mixed" ? DEFAULT_SESSION_ESSAY_LEVEL : remembered);
    setEssayTopic("");
    setEssayLength(DEFAULT_SESSION_PROMPT_ESSAY_LENGTH);
    setIncludeTranslation(true);
    setCopying(false);
  };

  const chooseMode = (next: SessionPromptMode) => {
    setMode(next);
    if (next === "essay" && level === "mixed") setLevel(DEFAULT_SESSION_ESSAY_LEVEL);
  };

  const chooseLevel = (next: UsagePromptLevel) => {
    setLevel(next);
    setStoredUsagePromptLevel(next);
  };

  const levelOptions = USAGE_PROMPT_LEVELS.filter(option => mode === "sentences" || option !== "mixed");
  const canCopy = termsQuery.isSuccess && !termsQuery.isFetching && terms.length > 0 && !copying;

  const copyPrompt = async () => {
    if (!terms.length) return;
    setCopying(true);
    try {
      const effectiveLevel: UsagePromptLevel = mode === "essay" && level === "mixed" ? DEFAULT_SESSION_ESSAY_LEVEL : level;
      const prompt = mode === "essay"
        ? buildSessionTermsPrompt({
          mode: "essay",
          level: effectiveLevel === "mixed" ? DEFAULT_SESSION_ESSAY_LEVEL : effectiveLevel,
          sessionHeading,
          scope: effectiveScope,
          searchQuery: effectiveScope === "search" ? queryText : null,
          terms,
          includeTranslation,
          essayTopic,
          essayLength,
        })
        : buildSessionTermsPrompt({
          mode: "sentences",
          level: effectiveLevel,
          sessionHeading,
          scope: effectiveScope,
          searchQuery: effectiveScope === "search" ? queryText : null,
          terms,
          includeTranslation,
        });
      await copyTextToClipboard(prompt);
      const levelText = effectiveLevel === "mixed" ? "mixed levels" : effectiveLevel.toUpperCase();
      const noun = terms.length === 1 ? "term" : "terms";
      toast.success(
        `AI prompt copied for ${terms.length} ${noun} at ${levelText}. Paste it into your AI chat.`,
        { id: toastId },
      );
      setOpen(false);
    } catch {
      toast.error("Could not copy the prompt. Try again.", { id: toastId });
    } finally {
      setCopying(false);
    }
  };

  const statusText = termsQuery.isPending
    ? "Loading terms…"
    : termsQuery.isError
      ? ""
      : terms.length > 0
        ? `${terms.length} unique ${terms.length === 1 ? "term" : "terms"} ready.`
        : "";

  const levelGridId = `session-prompt-level-${sessionId}`;
  const modeName = `session-prompt-mode-${sessionId}`;
  const scopeName = `session-prompt-scope-${sessionId}`;

  return <Dialog open={open} onOpenChange={changeOpen}>
    <DialogTrigger asChild>
      <Button type="button" variant="secondary" size="sm" className={className} aria-label="Copy AI prompt for this Session">
        <Copy strokeWidth={2.25} /> Copy AI prompt
      </Button>
    </DialogTrigger>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Copy AI prompt</DialogTitle>
        <DialogDescription>Build an essay or sentence exercise from the terms in this Session. Copy the prompt and paste it into your AI chat.</DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-6">
        <fieldset className="min-w-0 border-0 p-0">
          <legend className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.14em] text-muted-foreground">Output</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {SESSION_PROMPT_MODES.map(option => {
              const id = `session-prompt-mode-${sessionId}-${option}`;
              return <PromptOptionCard
                key={option}
                id={id}
                name={modeName}
                value={option}
                checked={option === mode}
                onChange={value => chooseMode(value as SessionPromptMode)}
                label={MODE_LABELS[option]}
                summary={MODE_SUMMARIES[option]}
              />;
            })}
          </div>
        </fieldset>

        {queryText && <fieldset className="min-w-0 border-0 p-0">
          <legend className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.14em] text-muted-foreground">Terms to include</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <PromptOptionCard
              id={`session-prompt-scope-${sessionId}-search`}
              name={scopeName}
              value="search"
              checked={effectiveScope === "search"}
              onChange={() => setScope("search")}
              label="Search results"
              ariaLabel={`Search results for “${queryText}”`}
              summary={`Only terms matching “${queryText}”.`}
            />
            <PromptOptionCard
              id={`session-prompt-scope-${sessionId}-all`}
              name={scopeName}
              value="all"
              checked={effectiveScope === "all"}
              onChange={() => setScope("all")}
              label="All session terms"
              summary="Every unique term in this Session."
            />
          </div>
        </fieldset>}

        <fieldset className="min-w-0 border-0 p-0">
          <legend className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.14em] text-muted-foreground">CEFR level</legend>
          <div id={levelGridId} className="mt-2 grid gap-2 sm:grid-cols-2">
            {levelOptions.map(option => <PromptOptionCard
              key={option}
              id={`${levelGridId}-${option}`}
              name={`session-prompt-level-${sessionId}`}
              value={option}
              checked={option === level}
              onChange={value => chooseLevel(value as UsagePromptLevel)}
              label={USAGE_PROMPT_LEVEL_LABELS[option]}
              summary={levelSummary(option, mode)}
            />)}
          </div>
        </fieldset>

        {mode === "essay" && <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor={`session-prompt-topic-${sessionId}`}>Essay topic (optional)</Label>
            <Input
              id={`session-prompt-topic-${sessionId}`}
              value={essayTopic}
              maxLength={200}
              placeholder="e.g. a morning commute"
              onChange={event => setEssayTopic(event.target.value)}
            />
            <p className="text-xs leading-relaxed text-muted-foreground">Leave blank to let the AI choose a topic that fits every term.</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor={`session-prompt-length-${sessionId}`}>Essay length</Label>
            <Select value={essayLength} onValueChange={next => setEssayLength(next as SessionPromptEssayLength)}>
              <SelectTrigger id={`session-prompt-length-${sessionId}`}><SelectValue /></SelectTrigger>
              <SelectContent>
                {SESSION_PROMPT_ESSAY_LENGTHS.map(option => <SelectItem key={option} value={option}>{ESSAY_LENGTH_LABELS[option]}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>}

        <SwitchRow
          label="Include Indonesian translation"
          help={mode === "essay" ? "Add a natural Indonesian translation after the essay." : "Add a natural Indonesian translation under each sentence."}
          checked={includeTranslation}
          onChange={setIncludeTranslation}
        />

        {termsQuery.isError && <div className="space-y-3">
          <Alert>{termsQuery.error instanceof Error ? termsQuery.error.message : "Could not load Session terms."}</Alert>
          <Button type="button" variant="secondary" size="sm" onClick={() => void termsQuery.refetch()}>Try again</Button>
        </div>}
        {termsQuery.isSuccess && terms.length === 0 && <p className="rounded-xl border-2 border-dashed border-ink p-4 text-sm leading-relaxed text-muted-foreground">
          {effectiveScope === "search" ? `No terms match “${queryText}” in this Session.` : "This Session has no terms yet."}
        </p>}
      </DialogBody>
      <DialogFooter>
        <div className="flex flex-col gap-3">
          <p role="status" className="text-xs leading-relaxed text-muted-foreground">{statusText}</p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <DialogClose asChild><Button type="button" variant="secondary">Cancel</Button></DialogClose>
            <Button type="button" disabled={!canCopy} onClick={() => void copyPrompt()}>
              <Copy strokeWidth={2.25} /> {copying ? "Copying…" : "Copy prompt"}
            </Button>
          </div>
        </div>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
