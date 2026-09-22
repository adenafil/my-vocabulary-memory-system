import { ArrowClockwise, Check, Copy, FileImage, Trash, UploadSimple, Warning } from "@phosphor-icons/react";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { uploadCapture } from "./capture-api";
import { createUploadBatch } from "@/features/sessions/session-api";

type QueueStatus = "waiting" | "uploading" | "saved" | "duplicate" | "failed";
type QueueItem = { id: string; file: File; status: QueueStatus; message?: string | undefined; duplicateOf?: string | undefined };
const validTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const maximumSize = 20 * 1024 * 1024;

function validate(file: File) {
  if (!validTypes.has(file.type)) return "Use a JPEG, PNG, or WebP image.";
  if (file.size > maximumSize) return "File exceeds the 20 MiB limit.";
  return null;
}

export function UploadQueue({ captureSessionId = null, label = "Add screenshots" }: { captureSessionId?: string | null; label?: string }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<QueueItem[]>([]);
  const [dragging, setDragging] = useState(false);
  const [processing, setProcessing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();
  const update = useCallback((id: string, patch: Partial<QueueItem>) => setItems(current => current.map(item => item.id === id ? { ...item, ...patch } : item)), []);

  const process = useCallback(async (newItems: QueueItem[]) => {
    setProcessing(true);
    const uploadable = newItems.filter(item => item.status !== "failed");
    if (uploadable.length === 0) { setProcessing(false); return; }
    let batch: { id: string };
    try { ({ batch } = await createUploadBatch(uploadable.length, captureSessionId)); }
    catch (error) { const message = error instanceof Error ? error.message : "Could not start the upload."; uploadable.forEach(item => update(item.id, { status: "failed", message })); setProcessing(false); return; }
    let cursor = 0;
    await Promise.all(Array.from({ length: Math.min(3, newItems.length) }, async () => {
      while (cursor < newItems.length) {
        const item = newItems[cursor++];
        if (!item || item.status === "failed") continue;
        update(item.id, { status: "uploading" });
        try {
          const result = await uploadCapture(item.file, { id: batch.id, position: uploadable.indexOf(item) });
          if (result.duplicate) update(item.id, { status: "duplicate", message: "Already saved — skipped", duplicateOf: result.capture.id });
          else update(item.id, { status: "saved" });
        }
        catch (error) { update(item.id, { status: "failed", message: error instanceof Error ? error.message : "Upload failed." }); }
      }
    }));
    await Promise.all([queryClient.invalidateQueries({ queryKey: ["captures"] }), queryClient.invalidateQueries({ queryKey: ["capture-counts"] }), queryClient.invalidateQueries({ queryKey: ["sessions"] }), queryClient.invalidateQueries({ queryKey: ["stats-activity"] })]);
    setProcessing(false);
  }, [captureSessionId, queryClient, update]);

  const addFiles = useCallback((files: File[]) => {
    if (processing) return;
    if (files.length > 200) toast.warning("Only the first 200 screenshots were queued.");
    const next = files.slice(0, 200).map(file => { const message = validate(file); return { id: crypto.randomUUID(), file, status: message ? "failed" : "waiting", ...(message ? { message } : {}) } satisfies QueueItem; });
    setItems(current => [...current, ...next]); setOpen(true); void process(next);
  }, [process, processing]);

  const retry = async (item: QueueItem) => { update(item.id, { status: "uploading", message: undefined, duplicateOf: undefined }); try { const { batch } = await createUploadBatch(1, captureSessionId); const result = await uploadCapture(item.file, { id: batch.id, position: 0 }); if (result.duplicate) update(item.id, { status: "duplicate", message: "Already saved — skipped", duplicateOf: result.capture.id }); else update(item.id, { status: "saved" }); await queryClient.invalidateQueries({ queryKey: ["captures"] }); await queryClient.invalidateQueries({ queryKey: ["capture-counts"] }); await queryClient.invalidateQueries({ queryKey: ["sessions"] }); await queryClient.invalidateQueries({ queryKey: ["stats-activity"] }); } catch (error) { update(item.id, { status: "failed", message: error instanceof Error ? error.message : "Upload failed." }); } };
  const saved = items.filter(item => item.status === "saved").length;
  const duplicates = items.filter(item => item.status === "duplicate").length;
  const failed = items.filter(item => item.status === "failed").length;

  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild><Button className="w-full sm:w-auto"><UploadSimple weight="bold" /> {label}</Button></DialogTrigger>
    <DialogContent>
      <DialogHeader><DialogTitle>Upload encounters</DialogTitle><DialogDescription>Select up to 200 screenshots. Wordkeep uploads three at once, preserves selection order, and keeps every file independent.</DialogDescription></DialogHeader>
      <button type="button" disabled={processing} className={`grid min-h-40 w-full place-items-center border-2 border-dashed p-6 text-center transition-colors disabled:cursor-wait disabled:opacity-55 ${dragging ? "border-primary bg-primary/10" : "border-ink bg-muted/50 hover:bg-secondary"}`} onClick={() => inputRef.current?.click()} onDragOver={event => { event.preventDefault(); if (!processing) setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={event => { event.preventDefault(); setDragging(false); addFiles([...event.dataTransfer.files]); }}>
        <span><UploadSimple size={32} weight="bold" className="mx-auto text-primary" /><strong className="mt-3 block">Drop screenshots or browse</strong><small className="mt-1 block text-muted-foreground">JPEG, PNG, or WebP · up to 20 MiB</small></span>
      </button>
      <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden disabled={processing} onChange={event => { addFiles([...(event.target.files ?? [])]); event.target.value = ""; }} />
      {items.length > 0 && <div className="mt-5 max-h-72 divide-y-2 divide-border overflow-y-auto border-2 border-border bg-card">
        {items.map(item => <div key={item.id} className="flex items-center gap-3 p-3"><FileImage className="shrink-0" weight="bold" /><div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{item.file.name}</p><p className={`truncate font-mono text-[10px] uppercase tracking-wider ${item.status === "failed" ? "text-destructive" : "text-muted-foreground"}`}>{item.message ?? item.status}</p></div>{item.status === "uploading" && <ArrowClockwise className="animate-spin text-primary" weight="bold" />}{item.status === "saved" && <Check className="text-primary" weight="bold" />}{item.status === "duplicate" && <>{item.duplicateOf && <Button asChild variant="ghost" size="sm"><Link to={`/captures/${item.duplicateOf}`}>Original</Link></Button>}<Copy className="text-muted-foreground" weight="bold" /></>}{item.status === "failed" && <><Warning className="text-destructive" weight="fill" /><Button variant="ghost" size="icon" disabled={processing} onClick={() => void retry(item)} aria-label={`Retry ${item.file.name}`}><ArrowClockwise /></Button></>}{item.status !== "uploading" && <Button variant="ghost" size="icon" disabled={processing} onClick={() => setItems(current => current.filter(entry => entry.id !== item.id))} aria-label={`Remove ${item.file.name}`}><Trash /></Button>}</div>)}
      </div>}
      {items.length > 0 && <div className="mt-4 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] font-bold uppercase tracking-wider"><span>{items.length} files</span><span>{saved} saved{duplicates > 0 && ` · ${duplicates} duplicate`} · {failed} failed</span>{duplicates > 0 && <Button variant="ghost" size="sm" disabled={processing} onClick={() => setItems(current => current.filter(entry => entry.status !== "duplicate"))}>Dismiss duplicates</Button>}</div>}
    </DialogContent>
  </Dialog>;
}
