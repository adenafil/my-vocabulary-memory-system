import { zodResolver } from "@hookform/resolvers/zod";
import { PencilSimple } from "@phosphor-icons/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MarkdownTextarea } from "@/components/ui/markdown-textarea";
import { FieldError, fieldA11y, focusFirstError } from "@/components/ui/form-field";
import { HelpLabel } from "@/components/ui/field-help";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetBody, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { emptyToNull } from "@/lib/utils";
import type { Term } from "@/types/api";
import { ApiError } from "@/lib/api-client";
import { updateTerm } from "./term-api";
import { partOfSpeechOptions } from "./term-dialog";

const schema = z.object({
  canonicalForm: z.string().trim().min(1, "Enter a canonical term.").max(200),
  partOfSpeech: z.string(),
  generalNote: z.string().max(10_000),
});
type Values = z.infer<typeof schema>;

export function TermEditDialog({ term, trigger, open: controlledOpen, onOpenChange }: { term: Term; trigger?: ReactNode; open?: boolean; onOpenChange?: (open: boolean) => void }) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = onOpenChange ?? setUncontrolledOpen;
  const queryClient = useQueryClient();
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { canonicalForm: term.canonicalForm, partOfSpeech: term.partOfSpeech, generalNote: term.generalNote ?? "" },
  });
  const mutation = useMutation({
    mutationFn: (values: Values) => updateTerm(term.id, {
      canonicalForm: values.canonicalForm,
      partOfSpeech: emptyToNull(values.partOfSpeech === "unspecified" ? "" : values.partOfSpeech),
      generalNote: emptyToNull(values.generalNote),
    }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["term-detail"] }),
        queryClient.invalidateQueries({ queryKey: ["term-stats"] }),
        queryClient.invalidateQueries({ queryKey: ["terms"] }),
        queryClient.invalidateQueries({ queryKey: ["stats-overview"] }),
      ]);
      toast.success("Term updated. Its timeline follows the term, not its wording.");
      setOpen(false);
    },
  });

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) form.reset({ canonicalForm: term.canonicalForm, partOfSpeech: term.partOfSpeech, generalNote: term.generalNote ?? "" });
  };

  return <Sheet open={open} onOpenChange={handleOpenChange}>
    {trigger === null ? null : <SheetTrigger asChild>{trigger ?? <Button variant="secondary" size="sm"><PencilSimple /> Edit term</Button>}</SheetTrigger>}
    <SheetContent>
      <SheetHeader><SheetTitle>Edit term</SheetTitle><SheetDescription>Renaming or reclassifying keeps every encounter — the timeline follows the term. Moving onto an existing form and part of speech is rejected; use “Merge term” on this page to combine duplicates instead.</SheetDescription></SheetHeader>
      <form className="flex min-h-0 flex-1 flex-col" onSubmit={form.handleSubmit(values => mutation.mutate(values), errors => focusFirstError(form, errors))}>
        <SheetBody className="grid content-start gap-5 sm:grid-cols-2">
        <div className="space-y-2 sm:col-span-2"><HelpLabel htmlFor="edit-canonical" label="canonical term" help="The base form you want to remember. Renaming updates how it displays everywhere.">Canonical term</HelpLabel><Input id="edit-canonical" {...form.register("canonicalForm")} {...fieldA11y("edit-canonical", form.formState.errors.canonicalForm)} /><FieldError id="edit-canonical" error={form.formState.errors.canonicalForm} /></div>
        <div className="space-y-2 sm:col-span-2"><HelpLabel htmlFor="edit-pos" label="part of speech" help="Pick the grammar role. Each spelling plus part of speech is its own timeline.">Part of speech</HelpLabel><Select value={form.watch("partOfSpeech") || "unspecified"} onValueChange={value => form.setValue("partOfSpeech", value === "unspecified" ? "" : value)}><SelectTrigger id="edit-pos"><SelectValue placeholder="Not specified" /></SelectTrigger><SelectContent><SelectItem value="unspecified">Not specified</SelectItem>{partOfSpeechOptions.map(option => <SelectItem key={option} value={option}>{option}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-2 sm:col-span-2"><HelpLabel htmlFor="edit-note" label="general note" help="A note about the term in general, shown on its timeline — separate from per-encounter meanings and notes. Markdown is supported: **bold**, *italic*, lists, and links. Line breaks are kept.">General note</HelpLabel><MarkdownTextarea id="edit-note" previewValue={form.watch("generalNote")} {...form.register("generalNote")} /></div>
        </SheetBody>
        <SheetFooter>
          {mutation.isError && <Alert className="mb-3">{mutation.error.message}{mutation.error instanceof ApiError && mutation.error.code === "TERM_ALREADY_EXISTS" ? " To combine their histories, close this and use “Merge term” on this page." : ""}</Alert>}
          <div className="flex flex-wrap justify-end gap-3"><SheetClose asChild><Button type="button" variant="ghost">Cancel</Button></SheetClose><Button type="submit" disabled={mutation.isPending}>{mutation.isPending ? "Saving…" : "Save changes"}</Button></div>
        </SheetFooter>
      </form>
    </SheetContent>
  </Sheet>;
}
