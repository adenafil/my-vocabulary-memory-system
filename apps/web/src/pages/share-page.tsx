import { ArrowClockwise, Check, Copy, FileImage, Tray, Warning } from "@phosphor-icons/react";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { uploadCapture } from "@/features/captures/capture-api";
import { createUploadBatch } from "@/features/sessions/session-api";
import { takePendingShares } from "@/features/share/share-store";

type ShareStatus = "waiting" | "uploading" | "saved" | "duplicate" | "failed";
type ShareItem = { id: string; file: File; status: ShareStatus; message?: string | undefined; captureId?: string | undefined };
const validTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const maximumSize = 20 * 1024 * 1024;

export function SharePage() {
  const [params] = useSearchParams();
  const received = params.get("received");
  const [items, setItems] = useState<ShareItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [processing, setProcessing] = useState(false);
  const processingRef = useRef(false);
  const queryClient = useQueryClient();
  const update = useCallback((id: string, patch: Partial<ShareItem>) => setItems(current => current.map(item => item.id === id ? { ...item, ...patch } : item)), []);

  const process = useCallback(async (queue: ShareItem[]) => {
    if (processingRef.current || queue.length === 0) return;
    processingRef.current = true;
    setProcessing(true);
    let batch: { id: string };
    try {
      ({ batch } = await createUploadBatch(queue.length, null));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not start the upload.";
      queue.forEach(item => update(item.id, { status: "failed", message }));
      processingRef.current = false;
      setProcessing(false);
      return;
    }
    let cursor = 0;
    await Promise.all(Array.from({ length: Math.min(3, queue.length) }, async () => {
      while (cursor < queue.length) {
        const item = queue[cursor++];
        if (!item) continue;
        update(item.id, { status: "uploading" });
        try {
          const result = await uploadCapture(item.file, { id: batch.id, position: queue.indexOf(item) });
          if (result.duplicate) update(item.id, { status: "duplicate", message: "Already saved — skipped", captureId: result.capture.id });
          else update(item.id, { status: "saved", captureId: result.capture.id });
        } catch (error) {
          update(item.id, { status: "failed", message: error instanceof Error ? error.message : "Upload failed." });
        }
      }
    }));
    await queryClient.invalidateQueries({ queryKey: ["captures"] });
    await queryClient.invalidateQueries({ queryKey: ["capture-counts"] });
    await queryClient.invalidateQueries({ queryKey: ["stats-activity"] });
    processingRef.current = false;
    setProcessing(false);
  }, [queryClient, update]);

  useEffect(() => {
    let cancelled = false;
    takePendingShares().then(pending => {
      if (cancelled) return;
      const queue = pending.map(entry => {
        const file = entry.blob instanceof File ? entry.blob : new File([entry.blob], entry.name || "shared-image", { type: entry.type });
        const invalid = !validTypes.has(file.type) ? "Use a JPEG, PNG, or WebP image." : file.size > maximumSize ? "File exceeds the 20 MiB limit." : null;
        return { id: entry.id, file, status: invalid ? "failed" as const : "waiting" as const, ...(invalid ? { message: invalid } : {}) };
      });
      setItems(queue);
      setLoaded(true);
      const uploadable = queue.filter(item => item.status === "waiting");
      if (uploadable.length > 0) void process(queue.filter(item => item.status !== "failed"));
    }).catch(() => setLoaded(true));
    return () => { cancelled = true; };
  }, [process]);

  const retry = async (item: ShareItem) => {
    update(item.id, { status: "uploading", message: undefined, captureId: undefined });
    try {
      const { batch } = await createUploadBatch(1, null);
      const result = await uploadCapture(item.file, { id: batch.id, position: 0 });
      if (result.duplicate) update(item.id, { status: "duplicate", message: "Already saved — skipped", captureId: result.capture.id });
      else update(item.id, { status: "saved", captureId: result.capture.id });
      await queryClient.invalidateQueries({ queryKey: ["captures"] });
      await queryClient.invalidateQueries({ queryKey: ["capture-counts"] });
      await queryClient.invalidateQueries({ queryKey: ["stats-activity"] });
    } catch (error) {
      update(item.id, { status: "failed", message: error instanceof Error ? error.message : "Upload failed." });
    }
  };

  const saved = items.filter(item => item.status === "saved").length;
  const failed = items.filter(item => item.status === "failed").length;

  return <div className="paper-grid min-h-dvh"><main className="mx-auto w-full max-w-3xl px-4 py-10 md:px-8 md:py-16">
    <p className="font-mono text-[11px] font-bold uppercase tracking-[0.18em] text-primary">Shared from your phone</p>
    <h1 className="mt-3 text-[clamp(2.2rem,5vw,3.6rem)] font-black leading-none tracking-[-0.04em]">Receiving screenshots</h1>
    <p className="mt-4 max-w-xl leading-relaxed text-muted-foreground">
      {received !== null ? `${received} file${received === "1" ? "" : "s"} arrived through the share sheet. ` : ""}Wordkeep saves each screenshot to your inbox independently.
    </p>
    {!loaded
      ? <p className="mt-8 font-mono text-xs font-bold uppercase tracking-wider text-muted-foreground">Checking for shared files…</p>
      : items.length === 0
        ? <section className="mt-8 border-2 border-dashed border-ink bg-card p-8 text-center"><Tray size={44} weight="bold" className="mx-auto text-primary" /><h2 className="mt-4 text-2xl font-black">Nothing shared yet.</h2><p className="mt-2 text-muted-foreground">Share a screenshot from any app to Wordkeep and it will land here.</p><Button asChild className="mt-6"><Link to="/inbox">Open inbox</Link></Button></section>
        : <section className="mt-8 divide-y-2 divide-border border-2 border-ink bg-card">
          {items.map(item => <div key={item.id} className="flex items-center gap-3 p-4">
            <FileImage className="shrink-0" weight="bold" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold">{item.file.name}</p>
              <p className={`truncate font-mono text-[10px] uppercase tracking-wider ${item.status === "failed" ? "text-destructive" : "text-muted-foreground"}`}>{item.message ?? item.status}</p>
            </div>
            {item.status === "uploading" && <ArrowClockwise className="animate-spin text-primary" weight="bold" />}
            {item.status === "saved" && <>
              {item.captureId && <Button asChild variant="ghost" size="sm"><Link to={`/captures/${item.captureId}`}>Open</Link></Button>}
              <Check className="text-primary" weight="bold" />
            </>}
            {item.status === "duplicate" && <>
              {item.captureId && <Button asChild variant="ghost" size="sm"><Link to={`/captures/${item.captureId}`}>Original</Link></Button>}
              <Copy className="text-muted-foreground" weight="bold" />
            </>}
            {item.status === "failed" && <>
              <Warning className="text-destructive" weight="fill" />
              <Button variant="ghost" size="icon" disabled={processing} onClick={() => void retry(item)} aria-label={`Retry ${item.file.name}`}><ArrowClockwise /></Button>
            </>}
          </div>)}
        </section>}
    {items.length > 0 && <div className="mt-4 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] font-bold uppercase tracking-wider"><span>{items.length} files · {saved} saved · {failed} failed</span><Button asChild variant="ghost" size="sm"><Link to="/inbox">Open inbox</Link></Button></div>}
  </main></div>;
}
