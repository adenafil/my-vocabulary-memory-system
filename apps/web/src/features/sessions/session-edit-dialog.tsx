import { zodResolver } from "@hookform/resolvers/zod";
import { PencilSimple } from "@phosphor-icons/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FieldError, fieldA11y, focusFirstError } from "@/components/ui/form-field";
import { HelpLabel } from "@/components/ui/field-help";
import { Input } from "@/components/ui/input";
import { Sheet, SheetBody, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { emptyToNull, fromDateTimeLocalValue, toDateTimeLocalValue } from "@/lib/utils";
import type { CaptureSession } from "@/types/api";
import { updateSession } from "./session-api";

const schema = z.object({
  name: z.string().max(500),
  sourceType: z.string().max(100),
  sourceTitle: z.string().max(500),
  sourceDetail: z.string().max(1_000),
  sourceUrl: z.union([z.literal(""), z.url("Enter a valid URL.").max(2_000)]),
  encounteredAt: z.string(),
});
type Values = z.infer<typeof schema>;

function defaultsFor(session: CaptureSession): Values {
  return {
    name: session.name ?? "",
    sourceType: session.sourceType ?? "",
    sourceTitle: session.sourceTitle ?? "",
    sourceDetail: session.sourceDetail ?? "",
    sourceUrl: session.sourceUrl ?? "",
    encounteredAt: session.encounteredAt ? toDateTimeLocalValue(session.encounteredAt) : "",
  };
}

export function SessionEditDialog({ session, trigger, open: controlledOpen, onOpenChange }: { session: CaptureSession; trigger?: ReactNode; open?: boolean; onOpenChange?: (open: boolean) => void }) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = onOpenChange ?? setUncontrolledOpen;
  const queryClient = useQueryClient();
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: defaultsFor(session) });
  const mutation = useMutation({
    mutationFn: (values: Values) => updateSession(session.id, {
      name: emptyToNull(values.name),
      sourceType: emptyToNull(values.sourceType),
      sourceTitle: emptyToNull(values.sourceTitle),
      sourceDetail: emptyToNull(values.sourceDetail),
      sourceUrl: emptyToNull(values.sourceUrl),
      encounteredAt: values.encounteredAt ? fromDateTimeLocalValue(values.encounteredAt, session.encounteredAt) : null,
    }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["sessions"] }),
        queryClient.invalidateQueries({ queryKey: ["session-detail", session.id] }),
        queryClient.invalidateQueries({ queryKey: ["captures"] }),
        queryClient.invalidateQueries({ queryKey: ["capture-counts"] }),
        queryClient.invalidateQueries({ queryKey: ["stats-activity"] }),
      ]);
      toast.success("Session updated.");
      setOpen(false);
    },
  });

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) form.reset(defaultsFor(session));
  };

  return <Sheet open={open} onOpenChange={handleOpenChange}>
    {trigger === null ? null : <SheetTrigger asChild>{trigger ?? <Button variant="ivory" size="sm" aria-label={`Edit ${session.name || session.sourceTitle || "session"}`}><PencilSimple /> Edit</Button>}</SheetTrigger>}
    <SheetContent>
      <SheetHeader><SheetTitle>Edit session</SheetTitle><SheetDescription>Fix the name or source details. Captures stay in this session — only the shared metadata changes.</SheetDescription></SheetHeader>
      <form className="flex min-h-0 flex-1 flex-col" onSubmit={form.handleSubmit(values => mutation.mutate(values), errors => focusFirstError(form, errors))}>
        <SheetBody className="grid content-start gap-5 sm:grid-cols-2">
        <div className="space-y-2 sm:col-span-2"><HelpLabel htmlFor={`session-name-${session.id}`} label="session name" help="A short name for this session, for example the episode or chapter you worked through.">Session name</HelpLabel><Input id={`session-name-${session.id}`} {...form.register("name")} {...fieldA11y(`session-name-${session.id}`, form.formState.errors.name)} /><FieldError id={`session-name-${session.id}`} error={form.formState.errors.name} /></div>
        <div className="space-y-2"><HelpLabel htmlFor={`session-type-${session.id}`} label="source type" help="What kind of source this is — film, series, article, book, conversation, and so on.">Source type</HelpLabel><Input id={`session-type-${session.id}`} {...form.register("sourceType")} {...fieldA11y(`session-type-${session.id}`, form.formState.errors.sourceType)} /><FieldError id={`session-type-${session.id}`} error={form.formState.errors.sourceType} /></div>
        <div className="space-y-2"><HelpLabel htmlFor={`session-title-${session.id}`} label="source title" help="The title of the source, for example the series or book name.">Source title</HelpLabel><Input id={`session-title-${session.id}`} {...form.register("sourceTitle")} {...fieldA11y(`session-title-${session.id}`, form.formState.errors.sourceTitle)} /><FieldError id={`session-title-${session.id}`} error={form.formState.errors.sourceTitle} /></div>
        <div className="space-y-2 sm:col-span-2"><HelpLabel htmlFor={`session-detail-${session.id}`} label="episode, chapter, or detail" help="Which part of the source this session covers, or a short synopsis.">Episode, chapter, or detail</HelpLabel><Textarea id={`session-detail-${session.id}`} rows={3} {...form.register("sourceDetail")} {...fieldA11y(`session-detail-${session.id}`, form.formState.errors.sourceDetail)} /><FieldError id={`session-detail-${session.id}`} error={form.formState.errors.sourceDetail} /></div>
        <div className="space-y-2 sm:col-span-2"><HelpLabel htmlFor={`session-url-${session.id}`} label="source url" help="A link back to the source, if there is one.">Source URL</HelpLabel><Input id={`session-url-${session.id}`} type="url" {...form.register("sourceUrl")} {...fieldA11y(`session-url-${session.id}`, form.formState.errors.sourceUrl)} /><FieldError id={`session-url-${session.id}`} error={form.formState.errors.sourceUrl} /></div>
        <div className="space-y-2 sm:col-span-2"><HelpLabel htmlFor={`session-encountered-${session.id}`} label="encountered at" help="When this session happened, if you know it. Captures without their own date inherit this value.">Encountered at</HelpLabel><Input id={`session-encountered-${session.id}`} type="datetime-local" {...form.register("encounteredAt")} /></div>
        </SheetBody>
        <SheetFooter>
          {mutation.isError && <Alert className="mb-3">{mutation.error.message}</Alert>}
          <div className="flex justify-end gap-3"><SheetClose asChild><Button type="button" variant="ghost">Cancel</Button></SheetClose><Button type="submit" disabled={mutation.isPending}>{mutation.isPending ? "Saving…" : "Save changes"}</Button></div>
        </SheetFooter>
      </form>
    </SheetContent>
  </Sheet>;
}
