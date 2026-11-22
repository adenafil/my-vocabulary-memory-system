import { Check } from "@phosphor-icons/react";
import { useEffect, useId, useRef, useState } from "react";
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
} from "@/components/ui/dialog";
import { SessionCombobox } from "@/features/sessions/session-combobox";
import { cn } from "@/lib/utils";
import type { ReviewQueue, ReviewRecognitionFilter } from "@/types/api";

const recognitionOptions: ReviewRecognitionFilter[] = ["unknown", "familiar", "uncertain", "known"];

const queueOptions: Array<{ value: ReviewQueue; label: string; description: string }> = [
  { value: "waiting", label: "Waiting", description: "New terms and terms whose review spacing has ended." },
  { value: "never", label: "Never reviewed", description: "Only terms with no saved review yet." },
  { value: "all", label: "All terms", description: "Everything, including terms still resting." },
];

export type ReviewSetup = {
  queue: ReviewQueue;
  captureSessionId: string | null;
  recognitions: ReviewRecognitionFilter[];
};

export function ReviewSetupDialog({ open, onOpenChange, value, sessionLabel, onApply }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value: ReviewSetup;
  sessionLabel?: string | null;
  onApply: (next: ReviewSetup) => void;
}) {
  const [draft, setDraft] = useState<ReviewSetup>(value);
  const latestValue = useRef(value);
  latestValue.current = value;
  const queueGroupName = useId();

  // Reset the draft only when the dialog opens, never when the page behind it
  // re-renders with a fresh value object.
  useEffect(() => {
    if (open) setDraft(latestValue.current);
  }, [open]);

  const setQueue = (queue: ReviewQueue) => setDraft(current => ({ ...current, queue }));
  const setSession = (captureSessionId: string | null) => setDraft(current => ({ ...current, captureSessionId }));
  const toggleRecognition = (value: ReviewRecognitionFilter) => setDraft(current => ({
    ...current,
    recognitions: current.recognitions.includes(value)
      ? current.recognitions.filter(item => item !== value)
      : [...current.recognitions, value],
  }));

  const apply = () => {
    onApply(draft);
    onOpenChange(false);
  };

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Review setup</DialogTitle>
        <DialogDescription>Choose the card pool and scope. Changing the Session starts a new round; the other choices keep this round.</DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-6">
        <fieldset className="min-w-0 border-0 p-0">
          <legend className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.14em] text-muted-foreground">Queue</legend>
          <div className="mt-2 grid gap-2">
            {queueOptions.map(option => {
              const selected = draft.queue === option.value;
              const id = `${queueGroupName}-${option.value}`;
              return <label
                key={option.value}
                htmlFor={id}
                className={cn(
                  "flex cursor-pointer items-start gap-3 rounded-xl border-2 border-ink p-3 transition-colors focus-within:ring-4 focus-within:ring-ring/50",
                  selected ? "bg-primary text-primary-foreground" : "bg-card hover:bg-secondary",
                )}
              >
                <input
                  id={id}
                  type="radio"
                  name={`${queueGroupName}-queue`}
                  value={option.value}
                  checked={selected}
                  onChange={() => setQueue(option.value)}
                  aria-describedby={`${id}-description`}
                  className="sr-only"
                />
                <span className={cn(
                  "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border-2 border-current",
                  selected && "bg-primary-foreground text-primary",
                )}>
                  {selected && <Check weight="bold" className="size-3" />}
                </span>
                <span className="min-w-0">
                  <span className="block font-black">{option.label}</span>
                  <span id={`${id}-description`} className={cn("mt-0.5 block text-xs leading-relaxed", selected ? "text-primary-foreground/80" : "text-muted-foreground")}>
                    {option.description}
                  </span>
                </span>
              </label>;
            })}
          </div>
        </fieldset>

        <fieldset className="min-w-0 border-0 p-0">
          <legend className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.14em] text-muted-foreground">Session</legend>
          <div className="mt-2 space-y-2">
            <SessionCombobox
              value={draft.captureSessionId}
              valueLabel={sessionLabel ?? null}
              onChange={setSession}
              emptyLabel="All sessions"
              emptyOptionLabel="All sessions"
              emptyOptionMeta="Review across every Session"
            />
            <p className="text-xs leading-relaxed text-muted-foreground">Changing Session starts a new review round.</p>
          </div>
        </fieldset>

        <fieldset className="min-w-0 border-0 p-0">
          <legend className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.14em] text-muted-foreground">Recognition</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {recognitionOptions.map(value => {
              const selected = draft.recognitions.includes(value);
              return <Button
                key={value}
                type="button"
                size="sm"
                variant={!selected ? "secondary" : value === "unknown" ? "destructive" : value === "familiar" ? "cyan" : value === "uncertain" ? "default" : "lime"}
                aria-pressed={selected}
                onClick={() => toggleRecognition(value)}
              >
                {value}
              </Button>;
            })}
            {draft.recognitions.length > 0 && <Button type="button" size="sm" variant="ghost" aria-label="Clear recognition" onClick={() => setDraft(current => ({ ...current, recognitions: [] }))}>Clear</Button>}
          </div>
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{draft.recognitions.length ? "Only matching states are included." : "All states included."}</p>
        </fieldset>
      </DialogBody>
      <DialogFooter>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <DialogClose asChild><Button type="button" variant="secondary">Cancel</Button></DialogClose>
          <Button type="button" onClick={apply}>Apply</Button>
        </div>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
