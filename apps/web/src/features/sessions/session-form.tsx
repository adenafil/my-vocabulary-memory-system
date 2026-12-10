import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetBody, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { createSession } from "./session-api";

export function SessionForm({ trigger, open: controlledOpen, onOpenChange }: { trigger?: ReactNode; open?: boolean; onOpenChange?: (open: boolean) => void }) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = onOpenChange ?? setUncontrolledOpen;
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (form: HTMLFormElement) => { const data = new FormData(form); const value = (key: string) => String(data.get(key) ?? "").trim() || null; return createSession({ name: value("name"), sourceType: value("sourceType"), sourceTitle: value("sourceTitle"), sourceDetail: value("sourceDetail"), sourceUrl: value("sourceUrl"), encounteredAt: null }); },
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: ["sessions"] }); setOpen(false); toast.success("Session created."); },
  });
  return <Sheet open={open} onOpenChange={setOpen}>
    {trigger === null ? null : <SheetTrigger asChild>{trigger ?? <Button variant="secondary">New Session</Button>}</SheetTrigger>}
    <SheetContent>
      <SheetHeader><SheetTitle>Create a Session</SheetTitle><SheetDescription>Group captures from one episode, chapter, article, game, or conversation. Every field is optional.</SheetDescription></SheetHeader>
      <form className="flex min-h-0 flex-1 flex-col" onSubmit={event => { event.preventDefault(); mutation.mutate(event.currentTarget); }}>
        <SheetBody className="grid content-start gap-4 sm:grid-cols-2">
          <div className="space-y-2 sm:col-span-2"><Label htmlFor="session-name">Session name</Label><Input id="session-name" name="name" placeholder="Shameless · S01E02" /></div>
          <div className="space-y-2"><Label htmlFor="source-type">Source type</Label><Input id="source-type" name="sourceType" placeholder="Series, book, article…" /></div>
          <div className="space-y-2"><Label htmlFor="source-title">Source title</Label><Input id="source-title" name="sourceTitle" /></div>
          <div className="space-y-2 sm:col-span-2"><Label htmlFor="source-detail">Episode, chapter, or detail</Label><Textarea id="source-detail" name="sourceDetail" rows={3} placeholder="Episode, chapter, or a short synopsis…" /></div>
          <div className="space-y-2 sm:col-span-2"><Label htmlFor="source-url">Source URL</Label><Input id="source-url" name="sourceUrl" type="url" /></div>
        </SheetBody>
        <SheetFooter>
          <div className="flex justify-end gap-3"><SheetClose asChild><Button type="button" variant="ghost">Cancel</Button></SheetClose><Button disabled={mutation.isPending}>{mutation.isPending ? "Creating…" : "Create Session"}</Button></div>
        </SheetFooter>
      </form>
    </SheetContent>
  </Sheet>;
}
