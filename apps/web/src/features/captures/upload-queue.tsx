import { RotateCw, ArrowDown, ArrowUp, Check, Copy, FileImage, Play, Trash, Upload, TriangleExclamationPoint } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Sheet, SheetBody, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { IconSticker } from "@/components/ui/sticker";
import { isNetworkError } from "@/features/pwa/use-online-status";
import { resolvePositionSlots } from "@/features/share/share-store";
import { uploadCapture } from "./capture-api";
import { createUploadBatch } from "@/features/sessions/session-api";

type QueueStatus = "waiting" | "uploading" | "saved" | "duplicate" | "failed";
type QueueItem = {
  id: string;
  groupId: string;
  position: number;
  expectedCount: number;
  batchId: string | null;
  file: File;
  status: QueueStatus;
  invalid: boolean;
  message?: string | undefined;
  duplicateOf?: string | undefined;
};
const validTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const maximumSize = 20 * 1024 * 1024;

function validate(file: File) {
  if (!validTypes.has(file.type)) return "Use a JPEG, PNG, or WebP image.";
  if (file.size > maximumSize) return "File exceeds the 20 MiB limit.";
  return null;
}

function groupOrder(items: QueueItem[]): Map<string, number> {
  const order = new Map<string, number>();
  for (const item of items) {
    if (!order.has(item.groupId)) order.set(item.groupId, order.size);
  }
  return order;
}

function sortQueueItems(items: QueueItem[]): QueueItem[] {
  const order = groupOrder(items);
  return items.toSorted((a, b) => (order.get(a.groupId) ?? 0) - (order.get(b.groupId) ?? 0) || a.position - b.position);
}

export function UploadQueue({ captureSessionId = null, label = "Add screenshots", variant }: { captureSessionId?: string | null; label?: string; /** Override when the page already has a primary action. */ variant?: ButtonProps["variant"] }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<QueueItem[]>([]);
  const [dragging, setDragging] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [started, setStarted] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const processingRef = useRef(false);
  const queryClient = useQueryClient();
  const update = useCallback((id: string, patch: Partial<QueueItem>) => setItems(current => current.map(item => item.id === id ? { ...item, ...patch } : item)), []);

  const invalidate = useCallback(async () => {
    await Promise.all([queryClient.invalidateQueries({ queryKey: ["captures"] }), queryClient.invalidateQueries({ queryKey: ["capture-counts"] }), queryClient.invalidateQueries({ queryKey: ["sessions"] }), queryClient.invalidateQueries({ queryKey: ["stats-activity"] })]);
  }, [queryClient]);

  const networkMessage = useCallback((error: unknown, fallback: string) => {
    if (isNetworkError(error)) return "Offline — try again when reconnected.";
    return error instanceof Error ? error.message : fallback;
  }, []);

  const process = useCallback(async (snapshot: QueueItem[]) => {
    const uploadable = snapshot.filter(item => !item.invalid && item.status !== "saved" && item.status !== "duplicate");
    if (uploadable.length === 0 || processingRef.current) return;
    processingRef.current = true;
    setProcessing(true);
    setStarted(true);
    try {
      const groups = new Map<string, QueueItem[]>();
      for (const item of uploadable) {
        const list = groups.get(item.groupId) ?? [];
        list.push(item);
        groups.set(item.groupId, list);
      }
      const batchByGroup = new Map<string, string>();
      for (const [groupId, groupItems] of groups) {
        const sorted = groupItems.toSorted((a, b) => a.position - b.position);
        const existing = sorted.find(item => item.batchId)?.batchId ?? null;
        if (existing) {
          batchByGroup.set(groupId, existing);
          continue;
        }
        const expectedCount = Math.max(sorted[0]?.expectedCount ?? sorted.length, Math.max(...sorted.map(item => item.position)) + 1);
        try {
          const { batch } = await createUploadBatch(expectedCount, captureSessionId);
          batchByGroup.set(groupId, batch.id);
          setItems(current => current.map(item => (item.groupId === groupId ? { ...item, batchId: batch.id } : item)));
        } catch (error) {
          const message = networkMessage(error, "Could not start the upload.");
          sorted.forEach(item => update(item.id, { status: "failed", message }));
        }
      }
      const queue = uploadable
        .map(item => ({ item, batchId: batchByGroup.get(item.groupId) ?? item.batchId }))
        .filter((entry): entry is { item: QueueItem; batchId: string } => Boolean(entry.batchId))
        .sort((a, b) => {
          const order = groupOrder(uploadable);
          return (order.get(a.item.groupId) ?? 0) - (order.get(b.item.groupId) ?? 0) || a.item.position - b.item.position;
        });
      let cursor = 0;
      await Promise.all(Array.from({ length: Math.min(3, queue.length) }, async () => {
        while (cursor < queue.length) {
          const entry = queue[cursor++];
          if (!entry) continue;
          const { item, batchId } = entry;
          update(item.id, { status: "uploading", message: undefined });
          try {
            const result = await uploadCapture(item.file, { id: batchId, position: item.position });
            if (result.duplicate) update(item.id, { status: "duplicate", message: "Already saved — skipped", duplicateOf: result.capture.id });
            else update(item.id, { status: "saved", message: undefined });
          } catch (error) {
            update(item.id, { status: "failed", message: networkMessage(error, "Upload failed.") });
          }
        }
      }));
      await invalidate();
    } finally {
      processingRef.current = false;
      setProcessing(false);
    }
  }, [captureSessionId, invalidate, networkMessage, update]);

  const addFiles = useCallback((files: File[]) => {
    if (processingRef.current) return;
    if (files.length > 200) toast.warning("Only the first 200 screenshots were queued.");
    const groupId = crypto.randomUUID();
    const sliced = files.slice(0, 200);
    const next = sliced.map((file, position) => {
      const message = validate(file);
      return {
        id: crypto.randomUUID(),
        groupId,
        position,
        expectedCount: sliced.length,
        batchId: null,
        file,
        status: message ? "failed" as const : "waiting" as const,
        invalid: Boolean(message),
        ...(message ? { message } : {}),
      } satisfies QueueItem;
    });
    setItems(current => [...current, ...next]);
    setOpen(true);
    setStarted(false);
  }, []);

  const startAll = useCallback(() => {
    const snapshot = items.map(item => (item.invalid || item.status === "saved" || item.status === "duplicate" ? item : { ...item, status: "waiting" as const, message: undefined }));
    setItems(snapshot);
    void process(snapshot);
  }, [items, process]);

  const retry = useCallback(async (target: QueueItem) => {
    if (target.invalid || processingRef.current) return;
    processingRef.current = true;
    setProcessing(true);
    update(target.id, { status: "uploading", message: undefined, duplicateOf: undefined });
    let batchId = target.batchId;
    if (!batchId) {
      const groupItems = items.filter(item => item.groupId === target.groupId && !item.invalid);
      const expectedCount = Math.max(target.expectedCount, target.position + 1, groupItems.length || 1);
      try {
        const created = await createUploadBatch(expectedCount, captureSessionId);
        batchId = created.batch.id;
        setItems(current => current.map(item => (item.groupId === target.groupId ? { ...item, batchId } : item)));
      } catch (error) {
        update(target.id, { status: "failed", message: networkMessage(error, "Could not start the upload.") });
        processingRef.current = false;
        setProcessing(false);
        return;
      }
    }
    try {
      const result = await uploadCapture(target.file, { id: batchId, position: target.position });
      if (result.duplicate) update(target.id, { status: "duplicate", message: "Already saved — skipped", duplicateOf: result.capture.id });
      else update(target.id, { status: "saved", message: undefined });
      await invalidate();
    } catch (error) {
      update(target.id, { status: "failed", message: networkMessage(error, "Upload failed.") });
    } finally {
      processingRef.current = false;
      setProcessing(false);
    }
  }, [captureSessionId, invalidate, items, networkMessage, update]);

  const move = useCallback((target: QueueItem, direction: -1 | 1) => {
    if (processingRef.current || target.invalid || target.status === "saved" || target.status === "duplicate" || target.status === "uploading") return;
    setItems(currentItems => {
      // Lock the order once the set has started uploading (the batch id is
      // assigned up front): a saved capture's server position is fixed, and a
      // saved row removed from this list must not free its position for reuse.
      if (currentItems.some(item => item.groupId === target.groupId && (item.status === "saved" || item.status === "duplicate" || item.batchId))) return currentItems;
      const group = currentItems.filter(item => item.groupId === target.groupId).sort((a, b) => a.position - b.position);
      const index = group.findIndex(item => item.id === target.id);
      const other = group[index + direction];
      if (index < 0 || !other) return currentItems;
      const ordered = group.map(item => item.id);
      const [moved] = ordered.splice(index, 1);
      if (!moved) return currentItems;
      ordered.splice(index + direction, 0, moved);
      // Reuse the group's current position slots so a position held by a
      // removed (already uploaded) row is never reassigned to another file.
      // Non-distinct slots fall back to indices through the shared helper,
      // exactly like storage does.
      const slots = resolvePositionSlots(group.map(item => item.position), group.length);
      const positionById = new Map(ordered.map((id, rank) => [id, slots[rank] ?? rank] as const));
      return currentItems.map(item => {
        const next = positionById.get(item.id);
        return next === undefined ? item : { ...item, position: next };
      });
    });
  }, []);

  const saved = items.filter(item => item.status === "saved").length;
  const duplicates = items.filter(item => item.status === "duplicate").length;
  const failed = items.filter(item => item.status === "failed").length;
  const retryableFailed = items.filter(item => item.status === "failed" && !item.invalid).length;
  const pending = items.filter(item => item.status === "waiting" || item.status === "uploading").length;

  return <Sheet open={open} onOpenChange={setOpen}>
    <SheetTrigger asChild><Button variant={variant} className="w-full sm:w-auto"><Upload strokeWidth={2.25} /> {label}</Button></SheetTrigger>
    <SheetContent>
      <SheetHeader><SheetTitle>Upload encounters</SheetTitle><SheetDescription>Select up to 200 screenshots. Check the story order, then start the upload. Wordkeep uploads three at a time, keeps every file independent, and locks the order once upload starts.</SheetDescription></SheetHeader>
      <SheetBody>
      <button type="button" disabled={processing} className={`grid min-h-40 w-full place-items-center rounded-2xl border-2 border-dashed p-6 text-center transition-colors disabled:cursor-wait disabled:opacity-55 ${dragging ? "border-ink bg-sticker-yellow/30" : "border-ink bg-muted/50 hover:bg-secondary"}`} onClick={() => inputRef.current?.click()} onDragOver={event => { event.preventDefault(); if (!processing) setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={event => { event.preventDefault(); setDragging(false); addFiles([...event.dataTransfer.files]); }}>
        <span className="block"><IconSticker tone="yellow" size="lg" className="mx-auto"><Upload size={26} strokeWidth={2.25} /></IconSticker><strong className="mt-3 block">Drop screenshots or browse</strong><small className="mt-1 block text-muted-foreground">JPEG, PNG, or WebP · up to 20 MiB</small></span>
      </button>
      <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden disabled={processing} onChange={event => { addFiles([...(event.target.files ?? [])]); event.target.value = ""; }} />
      {pending > 0 && !started && (
        <div className="mt-4"><Button className="w-full sm:w-auto" disabled={processing} onClick={startAll}><Play strokeWidth={2.25} /> Start upload</Button></div>
      )}
      {pending > 0 && started && (
        <div className="mt-4"><Button className="w-full sm:w-auto" disabled={processing} onClick={startAll}><Play strokeWidth={2.25} /> {processing ? "Uploading…" : "Start upload"}</Button></div>
      )}
      {retryableFailed > 0 && !processing && (
        <div className="mt-4"><Button variant="secondary" className="w-full sm:w-auto" onClick={startAll}><Play strokeWidth={2.25} /> Retry {retryableFailed} failed</Button></div>
      )}
      {items.length > 0 && <div className="mt-5 divide-y-2 divide-ink rounded-2xl border-2 border-ink bg-card">
        {sortQueueItems(items).map(item => <div key={item.id} className="flex items-center gap-3 p-3"><span className="grid size-7 shrink-0 place-items-center rounded-md border-2 border-sticker-ink bg-sticker-yellow font-mono text-[0.6875rem] font-black text-sticker-ink shadow-hard-sm" title={`Position ${item.position + 1}`}>{item.position + 1}</span><FileImage className="shrink-0" strokeWidth={2.25} /><div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{item.file.name}</p><p className={`truncate font-mono text-[0.6875rem] uppercase tracking-wider ${item.status === "failed" ? "text-destructive" : "text-muted-foreground"}`}>{item.message ?? item.status}</p></div>{!processing && (item.status === "waiting" || item.status === "failed") && !item.invalid && !items.some(entry => entry.groupId === item.groupId && (entry.status === "saved" || entry.status === "duplicate" || entry.batchId)) && <span className="flex shrink-0 gap-1"><Button variant="ghost" size="icon" onClick={() => move(item, -1)} aria-label={`Move ${item.file.name} earlier`}><ArrowUp /></Button><Button variant="ghost" size="icon" onClick={() => move(item, 1)} aria-label={`Move ${item.file.name} later`}><ArrowDown /></Button></span>}{item.status === "uploading" && <IconSticker tone="yellow" size="sm"><RotateCw className="animate-spin" size={14} strokeWidth={2.25} /></IconSticker>}{item.status === "saved" && <IconSticker tone="lime" size="sm"><Check size={14} strokeWidth={2.25} /></IconSticker>}{item.status === "duplicate" && <>{item.duplicateOf && <Button asChild variant="ghost" size="sm"><Link to={`/captures/${item.duplicateOf}`}>Original</Link></Button>}<IconSticker tone="ivory" size="sm"><Copy size={14} strokeWidth={2.25} /></IconSticker></>}{item.status === "failed" && <><IconSticker tone="pink" size="sm"><TriangleExclamationPoint size={14} strokeWidth={2.25} /></IconSticker>{!item.invalid && <Button variant="ghost" size="icon" disabled={processing} onClick={() => void retry(item)} aria-label={`Retry ${item.file.name}`}><RotateCw /></Button>}</>}{item.status !== "uploading" && <Button variant="ghost" size="icon" disabled={processing} onClick={() => setItems(current => current.filter(entry => entry.id !== item.id))} aria-label={`Remove ${item.file.name}`}><Trash /></Button>}</div>)}
      </div>}
      </SheetBody>
      <SheetFooter>
        <div className="flex flex-wrap items-center justify-end gap-3">
          {items.length > 0 && <div className="mr-auto flex flex-wrap items-center gap-2 font-mono text-[0.6875rem] font-bold uppercase tracking-wider"><span>{items.length} files</span><span>{saved} saved{duplicates > 0 && ` · ${duplicates} duplicate`} · {failed} failed</span>{duplicates > 0 && <Button variant="ghost" size="sm" disabled={processing} onClick={() => setItems(current => current.filter(entry => entry.status !== "duplicate"))}>Dismiss duplicates</Button>}</div>}
          <SheetClose asChild><Button variant="secondary">Close</Button></SheetClose>
        </div>
      </SheetFooter>
    </SheetContent>
  </Sheet>;
}
