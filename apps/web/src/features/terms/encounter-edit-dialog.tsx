import { zodResolver } from "@hookform/resolvers/zod";
import { PencilSimple } from "@phosphor-icons/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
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
import type { Encounter, Recognition } from "@/types/api";
import { updateEncounter } from "./term-api";

const schema = z.object({
  surfaceForm: z.string().max(200),
  meaningInContext: z.string().max(10_000),
  recognition: z.enum(["not_assessed", "unknown", "familiar", "uncertain", "known"]),
  note: z.string().max(10_000),
});
type Values = z.infer<typeof schema>;

export function EncounterEditDialog({ captureId, encounter }: { captureId: string; encounter: Encounter }) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      surfaceForm: encounter.surfaceForm ?? "",
      meaningInContext: encounter.meaningInContext ?? "",
      recognition: encounter.recognition ?? "not_assessed",
      note: encounter.note ?? "",
    },
  });
  const mutation = useMutation({
    mutationFn: (values: Values) => updateEncounter(encounter.id, {
      surfaceForm: emptyToNull(values.surfaceForm),
      meaningInContext: emptyToNull(values.meaningInContext),
      recognition: values.recognition === "not_assessed" ? null : values.recognition as Recognition,
      note: emptyToNull(values.note),
    }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["capture", captureId] }),
        queryClient.invalidateQueries({ queryKey: ["term-detail"] }),
      ]);
      toast.success("Encounter updated.");
      setOpen(false);
    },
  });

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) form.reset({ surfaceForm: encounter.surfaceForm ?? "", meaningInContext: encounter.meaningInContext ?? "", recognition: encounter.recognition ?? "not_assessed", note: encounter.note ?? "" });
  };

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogTrigger asChild><Button variant="ghost" size="icon" aria-label={`Edit ${encounter.term.canonicalForm}`}><PencilSimple /></Button></DialogTrigger>
    <DialogContent>
      <DialogHeader><DialogTitle>Edit encounter</DialogTitle><DialogDescription>Update how “{encounter.term.canonicalForm}” appeared in this moment. The canonical term itself stays unchanged.</DialogDescription></DialogHeader>
      <form className="grid gap-5 sm:grid-cols-2" onSubmit={form.handleSubmit(values => mutation.mutate(values))}>
        <div className="space-y-2"><HelpLabel htmlFor={`surface-${encounter.id}`} label="form shown" help="The exact form as it appeared in this screenshot — for example shelled out.">Form shown</HelpLabel><Input id={`surface-${encounter.id}`} placeholder="shelled out" {...form.register("surfaceForm")} /></div>
        <div className="space-y-2"><HelpLabel label="recognition" help="How well you knew the term before looking it up. Not assessed means you skipped rating; Unknown means you rated it as not knowing.">Recognition</HelpLabel><Select value={form.watch("recognition")} onValueChange={value => form.setValue("recognition", value as Values["recognition"])}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="not_assessed">Not assessed</SelectItem><SelectItem value="unknown">Unknown</SelectItem><SelectItem value="familiar">Familiar</SelectItem><SelectItem value="uncertain">Uncertain</SelectItem><SelectItem value="known">Known</SelectItem></SelectContent></Select></div>
        <div className="space-y-2 sm:col-span-2"><HelpLabel htmlFor={`meaning-${encounter.id}`} label="meaning in this context" help="What the term means right here, in this specific moment — not its general dictionary meaning.">Meaning in this context</HelpLabel><Textarea id={`meaning-${encounter.id}`} {...form.register("meaningInContext")} /></div>
        <div className="space-y-2 sm:col-span-2"><HelpLabel htmlFor={`note-${encounter.id}`} label="encounter note" help="Anything worth remembering about this single encounter — tone, surprise, or confusion. Not the meaning itself.">Encounter note</HelpLabel><Textarea id={`note-${encounter.id}`} rows={4} {...form.register("note")} /></div>
        {mutation.isError && <Alert className="sm:col-span-2">{mutation.error.message}</Alert>}
        <div className="flex justify-end gap-3 sm:col-span-2"><Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" disabled={mutation.isPending}>{mutation.isPending ? "Saving…" : "Save changes"}</Button></div>
      </form>
    </DialogContent>
  </Dialog>;
}
