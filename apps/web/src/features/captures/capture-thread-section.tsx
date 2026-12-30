import { ClipboardPaste, Copy, Languages, ListTree, Pencil, Plus, Trash } from "lucide-react";
import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useId, useState, type FormEvent, type SyntheticEvent } from "react";
import { toast } from "sonner";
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
import { ExpandableMarkdown } from "@/components/ui/expandable-markdown";
import { MarkdownTextarea } from "@/components/ui/markdown-textarea";
import { Sticker } from "@/components/ui/sticker";
import { ReadAloudButton } from "@/features/speech/read-aloud-button";
import { ReadAloudPassage, SpokenText } from "@/features/speech/read-aloud-passage";
import { EncounterCard, EncounterList } from "@/features/terms/encounter-list";
import { AiResultImportDialog } from "@/features/terms/ai-result-import-dialog";
import { TermDialog } from "@/features/terms/term-dialog";
import type { Capture, CaptureThreadItem, Encounter } from "@/types/api";
import { deleteCaptureThreadItem, saveCaptureThread } from "./capture-api";

type PendingDelete = {
  item: CaptureThreadItem;
  linkedCount: number;
};

async function refreshCaptureQueries(queryClient: QueryClient, captureId: string) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ["capture", captureId] }),
    queryClient.invalidateQueries({ queryKey: ["captures"] }),
    queryClient.invalidateQueries({ queryKey: ["capture-counts"] }),
    queryClient.invalidateQueries({ queryKey: ["sessions"] }),
    queryClient.invalidateQueries({ queryKey: ["stats-activity"] }),
  ]);
}

function ThreadParagraphCard({
  capture,
  threadItems,
  item,
  linkedEncounters,
  activeFrameId,
  onCopyPrompt,
  onDelete,
  deleting,
}: {
  capture: Capture;
  threadItems: CaptureThreadItem[];
  item: CaptureThreadItem;
  linkedEncounters: Encounter[];
  activeFrameId: string | null;
  onCopyPrompt: (item: CaptureThreadItem, trigger: HTMLElement) => void;
  onDelete: (target: PendingDelete) => void;
  deleting: boolean;
}) {
  const queryClient = useQueryClient();
  const translationFieldId = `thread-translation-${useId()}`;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.translation ?? "");

  const translationMutation = useMutation({
    mutationFn: (translation: string | null) => saveCaptureThread(
      capture.id,
      threadItems.map((row) => ({
        id: row.id,
        text: row.text,
        translation: row.id === item.id ? translation : (row.translation ?? null),
        startOffset: row.startOffset,
        endOffset: row.endOffset,
      })),
    ),
    onSuccess: async (data, translation) => {
      queryClient.setQueryData(["capture", capture.id], { capture: data.capture });
      await refreshCaptureQueries(queryClient, capture.id);
      setEditing(false);
      setDraft(translation ?? "");
      toast.success(
        translation === null
          ? `Translation removed from p${item.position}.`
          : `Translation saved for p${item.position}.`,
      );
    },
    onError: (error) => toast.error(error.message),
  });

  const pending = translationMutation.isPending;

  const startEditing = () => {
    setDraft(item.translation ?? "");
    setEditing(true);
  };

  const cancelEditing = () => {
    setDraft(item.translation ?? "");
    setEditing(false);
  };

  const handleSave = (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    const nextTranslation = draft.trim() ? draft.trim() : null;
    translationMutation.mutate(nextTranslation);
  };

  const handleCopyPrompt = (event: SyntheticEvent<HTMLButtonElement>) => {
    onCopyPrompt(item, event.currentTarget);
  };

  return <ReadAloudPassage text={item.text}>
    <section data-thread-item={item.position} aria-label={`Paragraph p${item.position}`} className="overflow-hidden rounded-2xl border-2 border-ink bg-card shadow-hard">
      <header className="border-b-2 border-ink bg-sticker-cyan/20 p-4">
        <div className="flex flex-col gap-3">
          <div className="min-w-0">
            <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">p{item.position}</p>
            <p className="mt-1 whitespace-pre-wrap break-words text-base font-semibold leading-relaxed"><SpokenText text={item.text} /></p>
          </div>
          <div role="group" aria-label={`Actions for paragraph ${item.position}`} className="flex flex-wrap items-center gap-1.5">
            <ReadAloudButton />
            <Button
              type="button"
              size="sm"
              variant="secondary"
              aria-label={`${item.translation ? "Edit" : "Add"} translation for paragraph ${item.position}`}
              disabled={pending}
              onClick={startEditing}
            ><Languages /> {item.translation ? "Edit translation" : "Add translation"}</Button>
            <TermDialog
              captureId={capture.id}
              frameId={activeFrameId}
              threadItemId={item.id}
              trigger={<Button type="button" size="sm" variant="secondary"><Plus /> Add term</Button>}
            />
            <AiResultImportDialog
              captureId={capture.id}
              frameId={activeFrameId}
              threadItemId={item.id}
              encounters={linkedEncounters}
              currentTranslation={item.translation}
              trigger={<Button type="button" size="sm" variant="secondary"><ClipboardPaste /> Paste AI result</Button>}
            />
            <Button type="button" size="sm" variant="secondary" onClick={handleCopyPrompt} aria-label={`Copy AI prompt for paragraph ${item.position}`}><Copy /> Copy AI prompt</Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="ml-auto"
              aria-label={`Delete paragraph ${item.position}`}
              disabled={deleting}
              onClick={() => onDelete({ item, linkedCount: linkedEncounters.length })}
            ><Trash /></Button>
          </div>
        </div>
      </header>
      <div className="p-4">
        {editing
          ? <form onSubmit={handleSave} className="mb-4 space-y-2 rounded-xl border-2 border-ink bg-sticker-sky/15 p-3">
            <label htmlFor={translationFieldId} className="block font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">
              Translation for p{item.position}
            </label>
            <MarkdownTextarea
              id={translationFieldId}
              rows={3}
              value={draft}
              previewValue={draft}
              disabled={pending}
              placeholder="Your translation, in your own words"
              previewFallback="Nothing to preview yet."
              onChange={event => setDraft(event.target.value)}
            />
            <div className="flex flex-wrap justify-end gap-2">
              {item.translation !== null && <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={pending}
                onClick={() => translationMutation.mutate(null)}
              >Remove translation</Button>}
              <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={cancelEditing}>Cancel</Button>
              <Button type="submit" size="sm" disabled={pending}>{pending ? "Saving…" : "Save translation"}</Button>
            </div>
          </form>
          : item.translation !== null && <div className="mb-4 rounded-xl border-2 border-ink bg-sticker-sky/20 p-3">
            <ExpandableMarkdown
              value={item.translation}
              label={<p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">Translation</p>}
              className="text-sm leading-relaxed"
              expandLabel="Show full translation"
            />
          </div>}
        {linkedEncounters.length > 0
          ? <div className="grid gap-4">
            {linkedEncounters.map(encounter => <EncounterCard key={encounter.id} captureId={capture.id} encounter={encounter} />)}
          </div>
          : <p className="text-sm text-muted-foreground">No terms anchored to this paragraph yet.</p>}
      </div>
    </section>
  </ReadAloudPassage>;
}

export function CaptureThreadSection({
  capture,
  encounters,
  activeFrameId = null,
  onBuildThread,
  onEditThread,
  onCopyParagraphPrompt,
}: {
  capture: Capture;
  encounters: Encounter[];
  activeFrameId?: string | null;
  onBuildThread: (trigger: HTMLElement) => void;
  onEditThread: (trigger: HTMLElement) => void;
  onCopyParagraphPrompt: (item: CaptureThreadItem, trigger: HTMLElement) => void;
}) {
  const queryClient = useQueryClient();
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  const threadItems = [...(capture.threadItems ?? [])].sort((left, right) => left.position - right.position);
  const threadItemIds = new Set(threadItems.map(item => item.id));
  const pageLevelEncounters = encounters.filter(encounter => !encounter.threadItemId || !threadItemIds.has(encounter.threadItemId));

  const deleteMutation = useMutation({
    mutationFn: (input: PendingDelete) => deleteCaptureThreadItem(capture.id, input.item.id),
    onSuccess: async (data, input) => {
      queryClient.setQueryData(["capture", capture.id], { capture: data.capture });
      await refreshCaptureQueries(queryClient, capture.id);
      const linkedCount = input.linkedCount;
      toast.success(
        linkedCount > 0
          ? `Paragraph ${input.item.position} deleted. ${linkedCount} linked ${linkedCount === 1 ? "term stays" : "terms stay"} on this capture as page-level.`
          : `Paragraph ${input.item.position} deleted.`,
      );
    },
    onError: (error) => toast.error(error.message),
  });

  if (threadItems.length === 0) {
    return <div className="space-y-4">
      <div className="rounded-2xl border-2 border-dashed border-ink bg-sticker-cyan/15 p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <Sticker tone="cyan"><ListTree strokeWidth={2.25} /> Thread</Sticker>
            <h3 className="mt-3 text-2xl font-black tracking-[-0.03em]">Break this page into paragraphs.</h3>
            <p className="mt-1 max-w-xl text-sm leading-relaxed text-muted-foreground">Split the page into ordered paragraphs p1, p2, and so on. Review and edit the split before saving, then anchor terms to each paragraph. Terms stay page-level until anchored.</p>
          </div>
          <Button type="button" className="shrink-0" onClick={event => onBuildThread(event.currentTarget)}><ListTree /> Build thread</Button>
        </div>
      </div>
      <EncounterList captureId={capture.id} encounters={encounters} />
    </div>;
  }

  return <div className="space-y-4">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <Sticker tone="cyan"><ListTree strokeWidth={2.25} /> Thread</Sticker>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{threadItems.length} {threadItems.length === 1 ? "paragraph" : "paragraphs"} · add terms under a paragraph, or keep them page-level.</p>
      </div>
      <Button type="button" variant="secondary" size="sm" onClick={event => onEditThread(event.currentTarget)}><Pencil /> Edit thread</Button>
    </div>

    <div className="grid gap-4">
      {threadItems.map(item => <ThreadParagraphCard
        key={item.id}
        capture={capture}
        threadItems={threadItems}
        item={item}
        linkedEncounters={encounters.filter(encounter => encounter.threadItemId === item.id)}
        activeFrameId={activeFrameId}
        onCopyPrompt={onCopyParagraphPrompt}
        onDelete={setPendingDelete}
        deleting={deleteMutation.isPending && pendingDelete?.item.id === item.id}
      />)}

      {pageLevelEncounters.length > 0 && <section data-thread-page-level aria-label="Page-level terms" className="overflow-hidden rounded-2xl border-2 border-dashed border-ink bg-muted/30">
        <header className="p-4">
          <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">Page-level terms</p>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">Terms not anchored to a paragraph, including terms whose paragraph was deleted. Their context falls back to this capture’s saved context and frame.</p>
        </header>
        <div className="p-4 pt-0">
          <div className="grid gap-4">
            {pageLevelEncounters.map(encounter => <EncounterCard key={encounter.id} captureId={capture.id} encounter={encounter} />)}
          </div>
        </div>
      </section>}
    </div>

    <AlertDialog open={pendingDelete !== null} onOpenChange={open => { if (!open && !deleteMutation.isPending) setPendingDelete(null); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete paragraph {pendingDelete?.item.position ?? ""}?</AlertDialogTitle>
          <AlertDialogDescription>
            {pendingDelete && pendingDelete.linkedCount > 0
              ? `This paragraph has ${pendingDelete.linkedCount} linked ${pendingDelete.linkedCount === 1 ? "term" : "terms"}. Deleting it keeps ${pendingDelete.linkedCount === 1 ? "that encounter" : "those encounters"} on this capture as page-level ${pendingDelete.linkedCount === 1 ? "term" : "terms"}, using the capture’s context instead of the paragraph.`
              : "This removes the paragraph from this capture’s Thread. Its text is not kept."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={deleteMutation.isPending}>Keep paragraph</AlertDialogCancel>
          <AlertDialogAction
            disabled={deleteMutation.isPending}
            onClick={() => {
              const target = pendingDelete;
              if (!target) return;
              deleteMutation.mutate(target, { onSettled: () => setPendingDelete(null) });
            }}
          >{deleteMutation.isPending ? "Deleting…" : "Delete paragraph"}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>;
}
