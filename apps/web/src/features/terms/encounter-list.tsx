import { Trash } from "@phosphor-icons/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { MarkdownText } from "@/components/ui/markdown-text";
import { PronounceButton } from "@/features/speech/pronounce-button";
import { RecognitionBadge } from "@/features/terms/recognition-badge";
import type { Encounter } from "@/types/api";
import { deleteEncounter } from "./term-api";
import { EncounterEditDialog } from "./encounter-edit-dialog";

export function EncounterList({ captureId, encounters }: { captureId: string; encounters: Encounter[] }) {
  const queryClient = useQueryClient();
  const mutation = useMutation({ mutationFn: deleteEncounter, onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: ["capture", captureId] }); await queryClient.invalidateQueries({ queryKey: ["stats-activity"] }); toast.success("Encounter removed. The term remains in your archive."); } });
  if (!encounters.length) return <div className="rounded-2xl border-2 border-dashed border-ink bg-muted/40 p-8 text-center text-sm text-muted-foreground">No terms yet. Start with the phrase that caught your attention.</div>;
  return <div className="divide-y-2 divide-ink border-y-2 border-ink">{encounters.map(encounter => {
    const surfaceForm = encounter.surfaceForm?.trim() ?? "";
    return <article key={encounter.id} className="grid gap-3 py-5 md:grid-cols-[minmax(150px,0.7fr)_auto_auto_auto_minmax(200px,1.3fr)] md:items-center md:gap-5"><div className="flex items-start justify-between gap-3 md:contents"><div className="min-w-0"><div className="flex flex-wrap items-center gap-x-2 gap-y-1"><h3 className="font-black tracking-[-0.02em]"><Link to={`/terms/${encounter.termId}`} className="underline decoration-sticker-purple decoration-2 underline-offset-4 hover:bg-sticker-purple hover:text-sticker-ink">{encounter.term.canonicalForm}</Link></h3><PronounceButton text={encounter.term.canonicalForm} /></div><div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1"><p className="text-xs text-muted-foreground">{encounter.surfaceForm || "Canonical form"}{encounter.term.partOfSpeech ? ` · ${encounter.term.partOfSpeech}` : ""}</p>{surfaceForm && <PronounceButton text={surfaceForm} label={`Play pronunciation of the form shown “${surfaceForm}”`} />}</div></div><div className="flex shrink-0 items-center gap-1 md:contents"><RecognitionBadge value={encounter.recognition} /><EncounterEditDialog captureId={captureId} encounter={encounter} /><AlertDialog><AlertDialogTrigger asChild><Button variant="ghost" size="icon" aria-label={`Remove ${encounter.term.canonicalForm}`}><Trash /></Button></AlertDialogTrigger><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Remove this encounter?</AlertDialogTitle><AlertDialogDescription>This unlinks the term from this capture. The canonical term remains available elsewhere in your archive.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Keep it</AlertDialogCancel><AlertDialogAction onClick={() => mutation.mutate(encounter.id)}>Remove encounter</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog></div></div><MarkdownText value={encounter.meaningInContext} fallback="No contextual meaning added." className="text-sm leading-relaxed text-muted-foreground" /></article>;
  })}</div>;
}
