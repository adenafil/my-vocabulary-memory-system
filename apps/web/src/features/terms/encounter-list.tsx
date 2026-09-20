import { Trash } from "@phosphor-icons/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { Encounter } from "@/types/api";
import { deleteEncounter } from "./term-api";
import { EncounterEditDialog } from "./encounter-edit-dialog";

export function EncounterList({ captureId, encounters }: { captureId: string; encounters: Encounter[] }) {
  const queryClient = useQueryClient();
  const mutation = useMutation({ mutationFn: deleteEncounter, onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: ["capture", captureId] }); await queryClient.invalidateQueries({ queryKey: ["stats-activity"] }); toast.success("Encounter removed. The term remains in your archive."); } });
  if (!encounters.length) return <div className="border-2 border-dashed border-border p-8 text-center text-sm text-muted-foreground">No terms yet. Start with the phrase that caught your attention.</div>;
  return <div className="divide-y-2 divide-border border-y-2 border-border">{encounters.map(encounter => <article key={encounter.id} className="grid gap-3 py-5 md:grid-cols-[minmax(150px,0.7fr)_minmax(200px,1.3fr)_auto_auto_auto] md:items-center md:gap-5"><div className="flex items-start justify-between gap-3 md:contents"><div className="min-w-0"><h3 className="font-black tracking-[-0.02em]"><Link to={`/terms/${encounter.termId}`} className="underline decoration-primary decoration-2 underline-offset-4 hover:bg-primary hover:text-primary-foreground">{encounter.term.canonicalForm}</Link></h3><p className="mt-1 text-xs text-muted-foreground">{encounter.surfaceForm || "Canonical form"}{encounter.term.partOfSpeech ? ` · ${encounter.term.partOfSpeech}` : ""}</p></div><div className="flex shrink-0 items-center gap-1 md:contents"><Badge variant={encounter.recognition ? "secondary" : "outline"}>{encounter.recognition ?? "not assessed"}</Badge><EncounterEditDialog captureId={captureId} encounter={encounter} /><AlertDialog><AlertDialogTrigger asChild><Button variant="ghost" size="icon" aria-label={`Remove ${encounter.term.canonicalForm}`}><Trash /></Button></AlertDialogTrigger><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Remove this encounter?</AlertDialogTitle><AlertDialogDescription>This unlinks the term from this capture. The canonical term remains available elsewhere in your archive.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Keep it</AlertDialogCancel><AlertDialogAction onClick={() => mutation.mutate(encounter.id)}>Remove encounter</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog></div></div><p className="text-sm leading-relaxed text-muted-foreground">{encounter.meaningInContext || "No contextual meaning added."}</p></article>)}</div>;
}
