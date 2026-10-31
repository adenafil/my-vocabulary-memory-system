import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { createSession } from "./session-api";

export function SessionForm() {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (form: HTMLFormElement) => { const data = new FormData(form); const value = (key: string) => String(data.get(key) ?? "").trim() || null; return createSession({ name: value("name"), sourceType: value("sourceType"), sourceTitle: value("sourceTitle"), sourceDetail: value("sourceDetail"), sourceUrl: value("sourceUrl"), encounteredAt: null }); },
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: ["sessions"] }); setOpen(false); toast.success("Session created."); },
  });
  return <Dialog open={open} onOpenChange={setOpen}><DialogTrigger asChild><Button variant="secondary">New Session</Button></DialogTrigger><DialogContent><DialogHeader><DialogTitle>Create a Session</DialogTitle><DialogDescription>Group captures from one episode, chapter, article, game, or conversation. Every field is optional.</DialogDescription></DialogHeader><form className="mt-6 grid gap-4 sm:grid-cols-2" onSubmit={event => { event.preventDefault(); mutation.mutate(event.currentTarget); }}><div className="space-y-2 sm:col-span-2"><Label htmlFor="session-name">Session name</Label><Input id="session-name" name="name" placeholder="Shameless · S01E02" /></div><div className="space-y-2"><Label htmlFor="source-type">Source type</Label><Input id="source-type" name="sourceType" placeholder="Series, book, article…" /></div><div className="space-y-2"><Label htmlFor="source-title">Source title</Label><Input id="source-title" name="sourceTitle" /></div><div className="space-y-2 sm:col-span-2"><Label htmlFor="source-detail">Episode, chapter, or detail</Label><Textarea id="source-detail" name="sourceDetail" rows={3} placeholder="Episode, chapter, or a short synopsis…" /></div><div className="space-y-2 sm:col-span-2"><Label htmlFor="source-url">Source URL</Label><Input id="source-url" name="sourceUrl" type="url" /></div><Button className="sm:col-start-2" disabled={mutation.isPending}>{mutation.isPending ? "Creating…" : "Create Session"}</Button></form></DialogContent></Dialog>;
}
