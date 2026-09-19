import { ArrowLeft, Trash } from "@phosphor-icons/react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { deleteCaptures, listSessionCaptures, setCaptureSession } from "@/features/captures/capture-api";
import { UploadQueue } from "@/features/captures/upload-queue";
import { deleteSession, getSession } from "@/features/sessions/session-api";

export function SessionPage() {
  const { sessionId = "" } = useParams();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const session = useQuery({ queryKey: ["session-detail", sessionId], queryFn: () => getSession(sessionId), enabled: Boolean(sessionId) });
  const captures = useInfiniteQuery({ queryKey: ["captures", "session", sessionId], queryFn: ({ pageParam }) => listSessionCaptures({ sessionId, ...(pageParam ? { cursor: pageParam } : {}) }), initialPageParam: "", getNextPageParam: page => page.nextCursor ?? undefined, enabled: Boolean(sessionId) });
  const refresh = async () => Promise.all([client.invalidateQueries({ queryKey: ["captures"] }), client.invalidateQueries({ queryKey: ["sessions"] }), client.invalidateQueries({ queryKey: ["session-detail", sessionId] })]);
  const remove = useMutation({ mutationFn: (disposition: "detach" | "delete") => deleteSession(sessionId, disposition), onSuccess: async () => { await client.invalidateQueries({ queryKey: ["sessions"] }); toast.success("Session deleted."); await navigate("/sessions"); } });
  const bulkDelete = useMutation({ mutationFn: () => deleteCaptures(selected), onSuccess: async () => { setSelected([]); setSelecting(false); setConfirmBulkDelete(false); await refresh(); toast.success("Selected screenshots deleted."); } });
  const detach = useMutation({ mutationFn: () => setCaptureSession(selected, null, "preserve_current"), onSuccess: async () => { setSelected([]); setSelecting(false); await refresh(); toast.success("Selected screenshots detached."); } });

  if (session.isPending) return <main className="mx-auto max-w-7xl p-8"><Skeleton className="h-72" /></main>;
  if (session.isError) return <main className="mx-auto max-w-3xl p-8"><Alert>{session.error.message}</Alert></main>;
  const value = session.data.session;
  const items = captures.data?.pages.flatMap(page => page.captures) ?? [];
  const toggle = (id: string) => setSelected(current => current.includes(id) ? current.filter(value => value !== id) : [...current, id]);

  return <main className="mx-auto max-w-[1500px] px-4 py-10 md:px-8">
    <Button asChild variant="ghost"><Link to="/sessions"><ArrowLeft /> Sessions</Link></Button>
    <header className="mt-8 grid gap-8 border-b-2 border-ink pb-10 lg:grid-cols-[1fr_auto]">
      <div><p className="font-mono text-[11px] font-bold uppercase tracking-[0.18em] text-primary">Capture Session</p><h1 className="mt-3 max-w-5xl text-[clamp(2.8rem,7vw,6.5rem)] font-black leading-[0.88] tracking-[-0.055em]">{value.name || value.sourceTitle || "UNTITLED SESSION"}</h1><p className="mt-5 font-mono text-xs uppercase tracking-wider text-muted-foreground">{[value.sourceType, value.sourceTitle, value.sourceDetail].filter(Boolean).join(" · ") || "Metadata can be added later"}</p></div>
      <div className="flex flex-wrap items-end gap-3"><UploadQueue captureSessionId={sessionId} /><AlertDialog><AlertDialogTrigger asChild><Button variant="destructive"><Trash /> Delete Session</Button></AlertDialogTrigger><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>What should happen to the screenshots?</AlertDialogTitle><AlertDialogDescription>Keep them as loose captures and preserve effective source metadata, or permanently delete the Session and every screenshot inside it.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter className="flex-wrap"><AlertDialogCancel>Cancel</AlertDialogCancel><Button variant="secondary" onClick={() => remove.mutate("detach")}>Keep screenshots</Button><AlertDialogAction onClick={() => remove.mutate("delete")}>Delete everything</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog></div>
    </header>
    <section className="mt-10">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-2xl font-black">All captures <Badge>{items.length} loaded</Badge></h2><div className="flex gap-2">{selecting && selected.length > 0 && <><Button variant="secondary" onClick={() => detach.mutate()}>Detach {selected.length}</Button><Button variant="destructive" onClick={() => setConfirmBulkDelete(true)}><Trash /> Delete {selected.length}</Button></>}<Button variant="secondary" onClick={() => { setSelecting(value => !value); setSelected([]); }}>{selecting ? "Cancel selection" : "Select"}</Button></div></div>
      {captures.isPending ? <Skeleton className="mt-6 h-80" /> : items.length === 0 ? <div className="mt-6 border-2 border-dashed border-ink p-16 text-center text-muted-foreground">No captures in this Session.</div> : <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{items.map(capture => { const content = <><div className={`relative aspect-[16/10] overflow-hidden border-2 ${selected.includes(capture.id) ? "border-primary bg-primary/10" : "border-ink bg-muted"} shadow-hard`}>{capture.thumbnailUrl && <img src={capture.thumbnailUrl} alt="" className="h-full w-full object-cover transition-transform group-hover:scale-[1.02]" />}<Badge className="absolute right-2 top-2">{selected.includes(capture.id) ? "Selected" : capture.status.replace("_", " ")}</Badge></div><p className="mt-3 truncate text-sm font-bold">{capture.originalFilename || "Untitled capture"}</p></>; return selecting ? <button type="button" key={capture.id} onClick={() => toggle(capture.id)} className="group border-t-2 border-ink pt-3 text-left">{content}</button> : <Link key={capture.id} to={`/captures/${capture.id}`} className="group border-t-2 border-ink pt-3">{content}</Link>; })}</div>}
      {captures.hasNextPage && <Button className="mt-8" variant="secondary" onClick={() => void captures.fetchNextPage()}>Load more</Button>}
    </section>
    <AlertDialog open={confirmBulkDelete} onOpenChange={setConfirmBulkDelete}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Permanently delete {selected.length} screenshots?</AlertDialogTitle><AlertDialogDescription>Their media, metadata, and linked encounters will be removed. Canonical terms remain.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction disabled={bulkDelete.isPending} onClick={() => bulkDelete.mutate()}>Delete permanently</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </main>;
}
