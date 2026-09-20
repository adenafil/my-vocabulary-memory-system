import { zodResolver } from "@hookform/resolvers/zod";
import { Check, MagnifyingGlass, Plus } from "@phosphor-icons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { HelpLabel } from "@/components/ui/field-help";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { emptyToNull } from "@/lib/utils";
import type { Recognition, Term } from "@/types/api";
import { createEncounter, createTerm, searchTerms } from "./term-api";

const schema = z.object({
  canonicalForm: z.string().trim().min(1, "Enter a canonical term.").max(200),
  partOfSpeech: z.string().max(100),
  surfaceForm: z.string().max(200),
  meaningInContext: z.string().max(10_000),
  recognition: z.enum(["not_assessed", "unknown", "familiar", "uncertain", "known"]),
  note: z.string().max(10_000),
});
export const partOfSpeechOptions = ["noun", "pronoun", "verb", "adjective", "adverb", "preposition", "conjunction", "interjection", "determiner", "phrasal verb"] as const;
type Values = z.infer<typeof schema>;

export function TermDialog({ captureId }: { captureId: string }) {
  const [open, setOpen] = useState(false);
  const [selectedTerm, setSelectedTerm] = useState<Term | null>(null);
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const queryClient = useQueryClient();
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { canonicalForm: "", partOfSpeech: "", surfaceForm: "", meaningInContext: "", recognition: "not_assessed", note: "" } });
  const canonicalForm = form.watch("canonicalForm");

  useEffect(() => { const timer = window.setTimeout(() => setDebouncedQuery(canonicalForm.trim()), 220); return () => window.clearTimeout(timer); }, [canonicalForm]);
  const results = useQuery({ queryKey: ["terms", debouncedQuery], queryFn: ({ signal }) => searchTerms(debouncedQuery, signal), enabled: open && debouncedQuery.length > 0 && !selectedTerm, staleTime: 60_000 });
  const mutation = useMutation({
    mutationFn: async (values: Values) => {
      const term = selectedTerm && selectedTerm.partOfSpeech === values.partOfSpeech
        ? selectedTerm
        : (await createTerm({ canonicalForm: values.canonicalForm, partOfSpeech: emptyToNull(values.partOfSpeech) })).term;
      return createEncounter(captureId, { termId: term.id, surfaceForm: emptyToNull(values.surfaceForm), meaningInContext: emptyToNull(values.meaningInContext), recognition: values.recognition === "not_assessed" ? null : values.recognition as Recognition, note: emptyToNull(values.note) });
    },
    onSuccess: async () => {
      const cached = queryClient.getQueryData<{ capture: { status: string } }>(["capture", captureId]);
      const wasInbox = cached?.capture.status === "inbox";
      await queryClient.invalidateQueries({ queryKey: ["capture", captureId] });
      await queryClient.invalidateQueries({ queryKey: ["captures"] });
      await queryClient.invalidateQueries({ queryKey: ["stats-activity"] });
      toast.success(wasInbox ? "Term linked to this moment. Moved to in progress." : "Term linked to this moment.");
      setOpen(false); setSelectedTerm(null); form.reset();
    },
  });

  const choose = (term: Term) => { setSelectedTerm(term); form.setValue("canonicalForm", term.canonicalForm, { shouldValidate: true }); form.setValue("partOfSpeech", term.partOfSpeech); };
  const onPartOfSpeechChange = (value: string) => {
    form.setValue("partOfSpeech", value === "unspecified" ? "" : value);
    if (selectedTerm && selectedTerm.partOfSpeech !== (value === "unspecified" ? "" : value)) setSelectedTerm(null);
  };
  const onOpenChange = (next: boolean) => { setOpen(next); if (!next) { setSelectedTerm(null); form.reset(); } };

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogTrigger asChild><Button variant="secondary"><Plus weight="bold" /> Add term</Button></DialogTrigger>
    <DialogContent className="flex max-h-[92dvh] w-[calc(100%-1rem)] flex-col overflow-hidden p-5 sm:w-[min(880px,calc(100%-2rem))] sm:p-8">
      <DialogHeader className="shrink-0"><DialogTitle>Link a term</DialogTitle><DialogDescription>Choose an existing canonical term, or create one before recording how it appeared here.</DialogDescription></DialogHeader>
      <form className="grid min-h-0 flex-1 content-start gap-5 overflow-y-auto pr-1 sm:grid-cols-2" onSubmit={form.handleSubmit(values => mutation.mutate(values))}>
        <div className="relative space-y-2 sm:col-span-2"><HelpLabel htmlFor="canonicalForm" label="canonical term" help="The base form you want to remember — for example shell out for shelled out. Pick an existing term or create a new one.">Canonical term</HelpLabel><div className="relative"><MagnifyingGlass className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" /><Input id="canonicalForm" className="pl-10 pr-10" autoComplete="off" {...form.register("canonicalForm", { onChange: () => setSelectedTerm(null) })} />{selectedTerm && <Check className="absolute right-3 top-1/2 -translate-y-1/2 text-primary" weight="bold" />}</div>{form.formState.errors.canonicalForm && <p className="text-sm font-semibold text-destructive">{form.formState.errors.canonicalForm.message}</p>}
          {!selectedTerm && debouncedQuery && results.data?.terms.length ? <div className="absolute left-0 right-0 top-[74px] z-20 border-2 border-ink bg-popover shadow-hard">{results.data.terms.map(term => <button key={term.id} type="button" className="flex w-full items-center justify-between border-b-2 border-border px-3 py-2.5 text-left last:border-b-0 hover:bg-secondary" onClick={() => choose(term)}><strong>{term.canonicalForm}</strong><span className="font-mono text-[10px] uppercase text-muted-foreground">{term.partOfSpeech || "Unspecified"}</span></button>)}</div> : null}
          {!selectedTerm && debouncedQuery && results.data?.terms.length === 0 && <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">No exact term yet. Saving will create it.</p>}
        </div>
        <div className="space-y-2"><HelpLabel htmlFor="surfaceForm" label="form shown" help="The exact form as it appeared in this capture — for example shelled out.">Form shown</HelpLabel><Input id="surfaceForm" placeholder="shelled out" {...form.register("surfaceForm")} /></div>
        <div className="space-y-2"><HelpLabel htmlFor="partOfSpeech" label="part of speech" help="Pick the grammar role of the canonical term. Changing it after picking an existing term creates a separate entry instead.">Part of speech</HelpLabel><Select value={form.watch("partOfSpeech") || "unspecified"} onValueChange={onPartOfSpeechChange}><SelectTrigger id="partOfSpeech"><SelectValue placeholder="Not specified" /></SelectTrigger><SelectContent><SelectItem value="unspecified">Not specified</SelectItem>{partOfSpeechOptions.map(option => <SelectItem key={option} value={option}>{option}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-2 sm:col-span-2"><HelpLabel htmlFor="meaningInContext" label="meaning in this context" help="What the term means right here, in this specific moment — not its general dictionary meaning.">Meaning in this context</HelpLabel><Textarea id="meaningInContext" {...form.register("meaningInContext")} /></div>
        <div className="space-y-2"><HelpLabel label="recognition" help="How well you knew the term before looking it up. Not assessed means you skipped rating; Unknown means you rated it as not knowing.">Recognition</HelpLabel><Select value={form.watch("recognition")} onValueChange={value => form.setValue("recognition", value as Values["recognition"])}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="not_assessed">Not assessed</SelectItem><SelectItem value="unknown">Unknown</SelectItem><SelectItem value="familiar">Familiar</SelectItem><SelectItem value="uncertain">Uncertain</SelectItem><SelectItem value="known">Known</SelectItem></SelectContent></Select></div>
        <div className="space-y-2"><HelpLabel htmlFor="termNote" label="encounter note" help="Anything worth remembering about this single encounter — tone, surprise, or confusion. Not the meaning itself.">Encounter note</HelpLabel><Textarea id="termNote" rows={4} {...form.register("note")} /></div>
        {mutation.isError && <Alert className="sm:col-span-2">{mutation.error.message}</Alert>}
        <div className="sticky bottom-0 flex justify-end gap-3 bg-background pb-1 pt-3 sm:col-span-2"><Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" disabled={mutation.isPending}>{mutation.isPending ? "Linking…" : selectedTerm ? "Link existing term" : "Create and link term"}</Button></div>
      </form>
    </DialogContent>
  </Dialog>;
}
