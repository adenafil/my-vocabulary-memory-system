import { zodResolver } from "@hookform/resolvers/zod";
import { TextAlignLeft } from "@phosphor-icons/react";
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
import { Textarea } from "@/components/ui/textarea";
import { emptyToNull } from "@/lib/utils";
import { createTextCapture } from "./capture-api";

const schema = z.object({
  textContent: z.string().trim().min(1, "Enter the text you found.").max(10_000),
  sourceType: z.string().trim().max(100),
  sourceTitle: z.string().trim().max(500),
  sourceUrl: z.string().trim().max(2_000).refine(value => value === "" || URL.canParse(value), { message: "Enter a valid URL." }),
});
type Values = z.infer<typeof schema>;

export function TextCaptureDialog({ captureSessionId = null }: { captureSessionId?: string | null }) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { textContent: "", sourceType: "", sourceTitle: "", sourceUrl: "" } });
  const mutation = useMutation({
    mutationFn: (values: Values) => createTextCapture({
      textContent: values.textContent.trim(),
      sourceType: emptyToNull(values.sourceType),
      sourceTitle: emptyToNull(values.sourceTitle),
      sourceUrl: emptyToNull(values.sourceUrl),
      ...(captureSessionId ? { captureSessionId } : {}),
    }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["captures"] }),
        queryClient.invalidateQueries({ queryKey: ["capture-counts"] }),
        queryClient.invalidateQueries({ queryKey: ["sessions"] }),
        queryClient.invalidateQueries({ queryKey: ["stats-activity"] }),
      ]);
      toast.success(captureSessionId ? "Text saved to this Session." : "Text saved to your inbox.");
      setOpen(false);
      form.reset();
    },
  });

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) {
      form.reset();
      mutation.reset();
    }
  };

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogTrigger asChild><Button variant="secondary" className="w-full sm:w-auto"><TextAlignLeft weight="bold" /> Add text</Button></DialogTrigger>
    <DialogContent>
      <DialogHeader><DialogTitle>Save a text</DialogTitle><DialogDescription>Paste a headline, quote, or passage you can copy — no screenshot needed. It joins the same inbox and curation flow as screenshots.</DialogDescription></DialogHeader>
      <form noValidate className="grid gap-5" onSubmit={form.handleSubmit(values => mutation.mutate(values))}>
        <div className="space-y-2"><HelpLabel htmlFor="text-content" label="text" help="The exact words you found, in the original language. Up to 10,000 characters.">Text</HelpLabel><Textarea id="text-content" rows={6} placeholder="Manchester City 5-3 Sunderland: Brobbey hat-trick proves fruitless…" {...form.register("textContent")} />{form.formState.errors.textContent && <p className="text-sm font-semibold text-destructive">{form.formState.errors.textContent.message}</p>}</div>
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-2"><HelpLabel htmlFor="text-source-type" label="source type" help="What kind of source this is — article, book, conversation, and so on.">Source type</HelpLabel><Input id="text-source-type" placeholder="Article, book…" {...form.register("sourceType")} /></div>
          <div className="space-y-2"><HelpLabel htmlFor="text-source-title" label="source title" help="The title of the source, for example the article headline or book name.">Source title</HelpLabel><Input id="text-source-title" placeholder="Football news" {...form.register("sourceTitle")} /></div>
        </div>
        <div className="space-y-2"><HelpLabel htmlFor="text-source-url" label="source URL" help="Optional link back to the source.">Source URL</HelpLabel><Input id="text-source-url" type="url" placeholder="https://…" {...form.register("sourceUrl")} />{form.formState.errors.sourceUrl && <p className="text-sm font-semibold text-destructive">{form.formState.errors.sourceUrl.message}</p>}</div>
        {mutation.isError && <Alert>{mutation.error.message}</Alert>}
        <div className="flex justify-end gap-3"><Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" disabled={mutation.isPending}>{mutation.isPending ? "Saving…" : "Save text"}</Button></div>
      </form>
    </DialogContent>
  </Dialog>;
}
