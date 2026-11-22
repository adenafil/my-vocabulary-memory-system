import { Trash } from "@phosphor-icons/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { ExpandableMarkdown } from "@/components/ui/expandable-markdown";
import { Sticker } from "@/components/ui/sticker";
import { PronounceButton } from "@/features/speech/pronounce-button";
import { RecognitionBadge } from "@/features/terms/recognition-badge";
import type { Encounter } from "@/types/api";
import { deleteEncounter } from "./term-api";
import { EncounterEditDialog } from "./encounter-edit-dialog";

export function EncounterList({ captureId, encounters }: { captureId: string; encounters: Encounter[] }) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: deleteEncounter,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["capture", captureId] });
      await queryClient.invalidateQueries({ queryKey: ["stats-activity"] });
      toast.success("Encounter removed. The term remains in your archive.");
    },
  });

  if (!encounters.length) return <div className="rounded-2xl border-2 border-dashed border-ink bg-muted/40 p-8 text-center text-sm text-muted-foreground">No terms yet. Start with the phrase that caught your attention.</div>;

  return <div className="grid gap-4">
    {encounters.map(encounter => <EncounterCard
      key={encounter.id}
      captureId={captureId}
      encounter={encounter}
      onRemove={() => mutation.mutate(encounter.id)}
      removePending={mutation.isPending && mutation.variables === encounter.id}
    />)}
  </div>;
}

function EncounterCard({ captureId, encounter, onRemove, removePending }: {
  captureId: string;
  encounter: Encounter;
  onRemove: () => void;
  removePending: boolean;
}) {
  const surfaceForm = encounter.surfaceForm?.trim() ?? "";
  return <article className="rounded-2xl border-2 border-ink bg-card p-4 shadow-hard sm:p-5">
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h3 className="min-w-0 break-words text-xl font-black tracking-[-0.02em] sm:text-2xl">
            <Link to={`/terms/${encounter.termId}`} className="underline decoration-sticker-purple decoration-2 underline-offset-4 hover:bg-sticker-purple hover:text-sticker-ink">{encounter.term.canonicalForm}</Link>
          </h3>
          <PronounceButton text={encounter.term.canonicalForm} />
          <RecognitionBadge value={encounter.recognition} />
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
            {surfaceForm
              ? <>
                <span className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.08em]">Form shown</span>
                <span className="break-words font-semibold text-foreground">“{surfaceForm}”</span>
              </>
              : <span className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.08em]">Canonical form</span>}
            {encounter.term.partOfSpeech && <>
              <span aria-hidden="true">·</span>
              <span>{encounter.term.partOfSpeech}</span>
            </>}
          </p>
          {surfaceForm && <PronounceButton text={surfaceForm} label={`Play pronunciation of the form shown “${surfaceForm}”`} />}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <EncounterEditDialog captureId={captureId} encounter={encounter} />
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="ghost" size="icon" disabled={removePending} aria-label={`Remove ${encounter.term.canonicalForm}`}><Trash /></Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Remove this encounter?</AlertDialogTitle>
              <AlertDialogDescription>This unlinks the term from this capture. The canonical term remains available elsewhere in your archive.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={removePending}>Keep it</AlertDialogCancel>
              <AlertDialogAction disabled={removePending} onClick={onRemove}>{removePending ? "Removing…" : "Remove encounter"}</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
    <div className="mt-4 border-t-2 border-ink/10 pt-4">
      <div className="max-w-[68ch]">
        <ExpandableMarkdown
          value={encounter.meaningInContext}
          label={<Sticker tone="purple">Meaning here</Sticker>}
          className="text-sm leading-relaxed text-foreground"
          fallback={<p className="text-sm text-muted-foreground">No contextual meaning added.</p>}
        />
      </div>
    </div>
  </article>;
}
