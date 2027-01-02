import { useQuery } from "@tanstack/react-query";
import { Check, Copy, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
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
  MAX_SESSION_PROMPT_TERMS,
  SESSION_PROMPT_ESSAY_LENGTHS,
  SESSION_PROMPT_ESSAY_LENGTH_WORDS,
  SESSION_PROMPT_MODES,
  buildSessionTermsPrompt,
  collectSessionPromptTerms,
  filterSessionPromptTerms,
  type SessionPromptEssayLength,
  type SessionPromptMode,
  type SessionPromptScope,
  type SessionPromptTerm,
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

type TermCheckboxRowProps = {
  term: SessionPromptTerm;
  sessionId: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
};

function TermCheckboxRow({ term, sessionId, checked, disabled, onChange }: TermCheckboxRowProps) {
  const id = `session-prompt-term-${sessionId}-${term.id}`;
  const meaning = term.meanings.length > 0 ? term.meanings.join("; ") : "meaning not recorded";
  return <label
    htmlFor={id}
    className={cn(
      "flex items-start gap-3 rounded-xl border-2 border-ink p-3 transition-colors focus-within:ring-4 focus-within:ring-ring/50",
      checked ? "bg-secondary" : "bg-card",
      disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer hover:bg-secondary/60",
    )}
  >
    <input
      id={id}
      type="checkbox"
      checked={checked}
      disabled={disabled}
      onChange={event => onChange(event.target.checked)}
      className="sr-only"
    />
    <span
      aria-hidden="true"
      className={cn(
        "mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border-2 border-ink",
        checked ? "bg-primary text-primary-foreground" : "bg-card text-transparent",
      )}
    >
      <Check strokeWidth={2.75} className="size-3.5" />
    </span>
    <span className="min-w-0">
      <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="font-black">{term.canonicalForm}</span>
        {term.partOfSpeech && <span className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">{term.partOfSpeech}</span>}
      </span>
      <span className="mt-0.5 line-clamp-2 block text-xs leading-relaxed text-muted-foreground">{meaning}</span>
    </span>
  </label>;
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
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [termFilter, setTermFilter] = useState("");
  const initializedScopeRef = useRef<string | null>(null);
  const queryText = searchQuery?.trim() ?? "";
  const effectiveScope: SessionPromptScope = queryText ? scope : "all";
  const scopeKey = effectiveScope === "search" ? `search:${queryText}` : "all";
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
  const filteredTerms = useMemo(() => filterSessionPromptTerms(terms, termFilter), [termFilter, terms]);
  const selectedTerms = useMemo(() => terms.filter(term => selectedIds.has(term.id)), [selectedIds, terms]);
  const selectedCount = selectedTerms.length;

  useEffect(() => {
    if (!open || !termsQuery.isSuccess) return;
    const key = `${sessionId}:${scopeKey}`;
    if (initializedScopeRef.current === key) return;
    const availableIds = new Set(terms.map(term => term.id));
    const firstLoad = initializedScopeRef.current === null;
    initializedScopeRef.current = key;
    if (firstLoad) {
      setSelectedIds(terms.length > 0 && terms.length <= MAX_SESSION_PROMPT_TERMS ? new Set(terms.map(term => term.id)) : new Set());
    } else {
      setSelectedIds(current => new Set([...current].filter(id => availableIds.has(id))));
    }
  }, [open, scopeKey, sessionId, terms, termsQuery.isSuccess]);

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
    setSelectedIds(new Set());
    setTermFilter("");
    initializedScopeRef.current = null;
  };

  const chooseMode = (next: SessionPromptMode) => {
    setMode(next);
    if (next === "essay" && level === "mixed") setLevel(DEFAULT_SESSION_ESSAY_LEVEL);
  };

  const chooseLevel = (next: UsagePromptLevel) => {
    setLevel(next);
    setStoredUsagePromptLevel(next);
  };

  const toggleTerm = (id: string, checked: boolean) => {
    setSelectedIds(current => {
      const next = new Set(current);
      if (checked) {
        if (next.size >= MAX_SESSION_PROMPT_TERMS) return current;
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  };

  const selectAllShown = () => {
    setSelectedIds(current => {
      const next = new Set(current);
      for (const term of filteredTerms) {
        if (next.size >= MAX_SESSION_PROMPT_TERMS) break;
        next.add(term.id);
      }
      return next;
    });
  };

  const clearSelection = () => setSelectedIds(new Set());
  const allShownSelected = filteredTerms.length > 0 && filteredTerms.every(term => selectedIds.has(term.id));
  const canSelectAllShown = filteredTerms.length > 0 && selectedCount < MAX_SESSION_PROMPT_TERMS && !allShownSelected;
  const levelOptions = USAGE_PROMPT_LEVELS.filter(option => mode === "sentences" || option !== "mixed");
  const canCopy = termsQuery.isSuccess && !termsQuery.isFetching && selectedCount > 0 && !copying;

  const copyPrompt = async () => {
    if (selectedTerms.length === 0) return;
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
          terms: selectedTerms,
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
          terms: selectedTerms,
          includeTranslation,
        });
      await copyTextToClipboard(prompt);
      const levelText = effectiveLevel === "mixed" ? "mixed levels" : effectiveLevel.toUpperCase();
      const noun = selectedTerms.length === 1 ? "term" : "terms";
      toast.success(
        `AI prompt copied for ${selectedTerms.length} ${noun} at ${levelText}. Paste it into your AI chat.`,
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
        ? selectedCount > 0
          ? `${selectedCount} of ${terms.length} ${terms.length === 1 ? "term" : "terms"} selected.`
          : `${terms.length} unique ${terms.length === 1 ? "term" : "terms"} loaded. Select at least one to copy.`
        : "";

  const levelGridId = `session-prompt-level-${sessionId}`;
  const modeName = `session-prompt-mode-${sessionId}`;
  const scopeName = `session-prompt-scope-${sessionId}`;
  const termsLegendId = `session-prompt-terms-${sessionId}`;

  return <Dialog open={open} onOpenChange={changeOpen}>
    <DialogTrigger asChild>
      <Button type="button" variant="secondary" size="sm" className={className} aria-label="Copy AI prompt for this Session">
        <Copy strokeWidth={2.25} /> Copy AI prompt
      </Button>
    </DialogTrigger>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Copy AI prompt</DialogTitle>
        <DialogDescription>Choose which terms to include, then build an essay or sentence exercise for your AI chat.</DialogDescription>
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

        {termsQuery.isSuccess && terms.length > 0 && <div className="min-w-0" role="group" aria-labelledby={termsLegendId}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id={termsLegendId} className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.14em] text-muted-foreground">Terms</h3>
            <span aria-live="polite" className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">
              {selectedCount} / {MAX_SESSION_PROMPT_TERMS} selected
            </span>
          </div>
          <div className="mt-2 space-y-2">
            <div className="relative">
              <Search aria-hidden="true" strokeWidth={2.25} className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="search"
                aria-label="Search terms"
                placeholder="Search terms"
                value={termFilter}
                onChange={event => setTermFilter(event.target.value)}
                className="pl-9"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs leading-relaxed text-muted-foreground">Select up to {MAX_SESSION_PROMPT_TERMS} terms per prompt.</p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="secondary" size="sm" disabled={!canSelectAllShown} onClick={selectAllShown}>Select all shown</Button>
                <Button type="button" variant="secondary" size="sm" disabled={selectedCount === 0} onClick={clearSelection}>Clear</Button>
              </div>
            </div>
          </div>
          <div className="mt-3 max-h-64 space-y-2 overflow-y-auto pr-1">
            {filteredTerms.length > 0
              ? filteredTerms.map(term => <TermCheckboxRow
                key={term.id}
                term={term}
                sessionId={sessionId}
                checked={selectedIds.has(term.id)}
                disabled={!selectedIds.has(term.id) && selectedCount >= MAX_SESSION_PROMPT_TERMS}
                onChange={checked => toggleTerm(term.id, checked)}
              />)
              : <p className="rounded-xl border-2 border-dashed border-ink p-3 text-xs leading-relaxed text-muted-foreground">
                No terms match “{termFilter.trim()}”.
              </p>}
          </div>
        </div>}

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
