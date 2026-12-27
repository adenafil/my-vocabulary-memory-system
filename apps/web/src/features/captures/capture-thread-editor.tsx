import { ArrowDown, ArrowUp, Plus, Save, Trash } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type RefObject } from "react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Sheet, SheetBody, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type { Capture } from "@/types/api";
import { saveCaptureThread, type SaveCaptureThreadItemInput } from "./capture-api";
import { createThreadDraftItem, MAX_THREAD_ITEMS, MAX_THREAD_ITEM_CHARS, type ThreadDraftItem } from "./thread-split";

type PendingRemoval = {
  key: string;
  position: number;
  linkedTerms: number;
};

export function ThreadEditorSheet({
  capture,
  open,
  onOpenChange,
  initialItems,
  returnFocus,
}: {
  capture: Capture;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialItems: readonly ThreadDraftItem[];
  returnFocus?: RefObject<HTMLElement | null>;
}) {
  const queryClient = useQueryClient();
  const [rows, setRows] = useState<ThreadDraftItem[]>(() => (initialItems.length > 0 ? initialItems.map(item => ({ ...item })) : [createThreadDraftItem()]));
  const [error, setError] = useState<string | null>(null);
  const [pendingRemoval, setPendingRemoval] = useState<PendingRemoval | null>(null);

  const linkedTermsByItem = useMemo(() => {
    const counts = new Map<string, number>();
    for (const encounter of capture.encounters ?? []) {
      if (!encounter.threadItemId) continue;
      counts.set(encounter.threadItemId, (counts.get(encounter.threadItemId) ?? 0) + 1);
    }
    return counts;
  }, [capture.encounters]);

  const mutation = useMutation({
    mutationFn: (items: SaveCaptureThreadItemInput[]) => saveCaptureThread(capture.id, items),
    onSuccess: async (data) => {
      const cached = queryClient.getQueryData<{ capture?: Capture }>(["capture", capture.id]);
      const wasInbox = (cached?.capture?.status ?? capture.status) === "inbox";
      queryClient.setQueryData(["capture", capture.id], { capture: data.capture });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["capture", capture.id] }),
        queryClient.invalidateQueries({ queryKey: ["captures"] }),
        queryClient.invalidateQueries({ queryKey: ["capture-counts"] }),
        queryClient.invalidateQueries({ queryKey: ["sessions"] }),
        queryClient.invalidateQueries({ queryKey: ["stats-activity"] }),
      ]);
      toast.success(wasInbox ? "Thread saved. Moved to in progress." : "Thread saved.");
      onOpenChange(false);
    },
    onError: (cause) => toast.error(cause.message),
  });

  useEffect(() => {
    if (!open) return;
    setRows(initialItems.length > 0 ? initialItems.map(item => ({ ...item })) : [createThreadDraftItem()]);
    setError(null);
    setPendingRemoval(null);
    mutation.reset();
    // Only re-seed when the sheet opens; edits must survive capture refetches.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialItems]);

  const pending = mutation.isPending;

  const updateRow = (key: string, updater: (row: ThreadDraftItem) => ThreadDraftItem) => {
    setError(null);
    setRows(current => current.map(row => (row.key === key ? updater(row) : row)));
  };

  const updateText = (key: string, text: string) => {
    updateRow(key, (row) => {
      const hadOffsets = row.startOffset != null || row.endOffset != null;
      return {
        ...row,
        text,
        ...(hadOffsets ? { startOffset: null, endOffset: null } : {}),
      };
    });
  };

  const moveRow = (index: number, direction: -1 | 1) => {
    setError(null);
    setRows(current => {
      const target = index + direction;
      if (target < 0 || target >= current.length) return current;
      const next = [...current];
      const [row] = next.splice(index, 1);
      if (!row) return current;
      next.splice(target, 0, row);
      return next;
    });
  };

  const removeRow = (key: string) => {
    setRows(current => current.filter(row => row.key !== key));
    setPendingRemoval(null);
  };

  const requestRemoveRow = (row: ThreadDraftItem, index: number) => {
    const linkedTerms = row.id ? linkedTermsByItem.get(row.id) ?? 0 : 0;
    if (row.id && linkedTerms > 0) {
      setPendingRemoval({ key: row.key, position: index + 1, linkedTerms });
      return;
    }
    removeRow(row.key);
  };

  const addRow = () => {
    if (rows.length >= MAX_THREAD_ITEMS) return;
    setError(null);
    setRows(current => [...current, createThreadDraftItem()]);
  };

  const save = () => {
    if (pending) return;
    if (rows.length === 0) {
      setError("Add at least one paragraph. To clear the Thread, delete its paragraphs from the capture page.");
      return;
    }
    if (rows.length > MAX_THREAD_ITEMS) {
      setError(`A Thread can hold at most ${MAX_THREAD_ITEMS} paragraphs.`);
      return;
    }
    const trimmed = rows.map(row => row.text.trim());
    const firstEmpty = trimmed.findIndex(text => text.length === 0);
    if (firstEmpty >= 0) {
      setError(`Paragraph ${firstEmpty + 1} needs text. Write something or remove it.`);
      return;
    }
    const tooLong = trimmed.findIndex(text => text.length > MAX_THREAD_ITEM_CHARS);
    if (tooLong >= 0) {
      setError(`Paragraph ${tooLong + 1} holds up to ${MAX_THREAD_ITEM_CHARS.toLocaleString("en-US")} characters.`);
      return;
    }
    setError(null);
    const items: SaveCaptureThreadItemInput[] = rows.map((row, index) => {
      const item: SaveCaptureThreadItemInput = { text: trimmed[index]! };
      if (row.id) item.id = row.id;
      if (row.startOffset != null && row.endOffset != null) {
        item.startOffset = row.startOffset;
        item.endOffset = row.endOffset;
      }
      return item;
    });
    mutation.mutate(items);
  };

  const handleOpenChange = (next: boolean) => {
    if (pending) return;
    onOpenChange(next);
  };

  return <>
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetContent closeLabel="Close Thread editor" onCloseAutoFocus={event => { event.preventDefault(); returnFocus?.current?.focus(); }}>
        <SheetHeader>
          <SheetTitle>Review this Thread</SheetTitle>
          <SheetDescription>Break the capture into ordered paragraphs before saving. Each paragraph becomes p1, p2, and so on, and terms can be anchored to it afterwards.</SheetDescription>
        </SheetHeader>
        <SheetBody className="space-y-4">
          {rows.map((row, index) => {
            const tooLong = row.text.length > MAX_THREAD_ITEM_CHARS;
            return <div key={row.key} className="rounded-2xl border-2 border-ink bg-card p-3 shadow-hard-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor={`thread-paragraph-${row.key}`} className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                  p{index + 1} <span className="font-normal normal-case tracking-normal">{row.id ? "· saved paragraph" : "· new paragraph"}</span>
                </label>
                <div className="flex items-center gap-1">
                  <Button type="button" variant="ghost" size="icon" aria-label={`Move paragraph ${index + 1} up`} disabled={pending || index === 0} onClick={() => moveRow(index, -1)}><ArrowUp /></Button>
                  <Button type="button" variant="ghost" size="icon" aria-label={`Move paragraph ${index + 1} down`} disabled={pending || index === rows.length - 1} onClick={() => moveRow(index, 1)}><ArrowDown /></Button>
                  <Button type="button" variant="ghost" size="icon" aria-label={`Remove paragraph ${index + 1}`} disabled={pending} onClick={() => requestRemoveRow(row, index)}><Trash /></Button>
                </div>
              </div>
              <Textarea
                id={`thread-paragraph-${row.key}`}
                value={row.text}
                rows={4}
                maxLength={MAX_THREAD_ITEM_CHARS}
                disabled={pending}
                onChange={event => updateText(row.key, event.target.value)}
                className="mt-2"
              />
              <p className={cn("mt-1 text-right font-mono text-[0.6875rem]", tooLong ? "font-bold text-destructive" : "text-muted-foreground")}>
                {row.text.length.toLocaleString("en-US")} / {MAX_THREAD_ITEM_CHARS.toLocaleString("en-US")}
              </p>
            </div>;
          })}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button type="button" variant="secondary" onClick={addRow} disabled={pending || rows.length >= MAX_THREAD_ITEMS}><Plus /> Add paragraph</Button>
            <p className="font-mono text-[0.6875rem] uppercase tracking-wider text-muted-foreground">{rows.length} / {MAX_THREAD_ITEMS} paragraphs</p>
          </div>
          {error !== null && <Alert>{error}</Alert>}
        </SheetBody>
        <SheetFooter>
          {mutation.isError && <Alert className="mb-3">{mutation.error.message}</Alert>}
          <div className="flex flex-wrap justify-end gap-3">
            <SheetClose asChild><Button type="button" variant="ghost" disabled={pending}>Cancel</Button></SheetClose>
            <Button type="button" onClick={save} disabled={pending}><Save /> {pending ? "Saving…" : "Save thread"}</Button>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
    <AlertDialog open={pendingRemoval !== null} onOpenChange={next => { if (!next) setPendingRemoval(null); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove paragraph {pendingRemoval?.position ?? ""}?</AlertDialogTitle>
          <AlertDialogDescription>
            This paragraph has {pendingRemoval?.linkedTerms ?? 0} linked {pendingRemoval?.linkedTerms === 1 ? "term" : "terms"}. Saving this Thread will keep {pendingRemoval?.linkedTerms === 1 ? "it" : "them"} on this capture as page-level {pendingRemoval?.linkedTerms === 1 ? "term" : "terms"}.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep paragraph</AlertDialogCancel>
          <AlertDialogAction onClick={() => { if (pendingRemoval) removeRow(pendingRemoval.key); }}>Remove paragraph</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>;
}
