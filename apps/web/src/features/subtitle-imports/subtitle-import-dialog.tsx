import { Subtitles } from "@phosphor-icons/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { HelpLabel } from "@/components/ui/field-help";
import { Input } from "@/components/ui/input";
import { Sheet, SheetBody, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { SessionCombobox } from "@/features/sessions/session-combobox";
import { uploadSubtitleFile } from "./subtitle-import-api";

export function SubtitleImportDialog({ captureSessionId }: { captureSessionId?: string }) {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: () => {
      if (!file) throw new Error("Choose an SRT file first.");
      return uploadSubtitleFile(file, captureSessionId ?? sessionId);
    },
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ["subtitle-imports"] });
      toast.success(`${result.import.totalCues} cues queued. They will arrive in the Inbox gradually.`);
      setOpen(false);
      setFile(null);
      setSessionId(null);
      if (fileInput.current) fileInput.current.value = "";
    },
  });

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) {
      mutation.reset();
      setFile(null);
      setSessionId(null);
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  return <Sheet open={open} onOpenChange={onOpenChange}>
    <SheetTrigger asChild><Button variant="secondary" className="w-full sm:w-auto"><Subtitles weight="bold" /> Import SRT</Button></SheetTrigger>
    <SheetContent>
      <SheetHeader>
        <SheetTitle>Import subtitles</SheetTitle>
        <SheetDescription>Upload an SRT file. One subtitle cue becomes one text Capture, inserted in cue order by the background worker at about 30 cues per minute.</SheetDescription>
      </SheetHeader>
      <form noValidate className="flex min-h-0 flex-1 flex-col" onSubmit={(event) => { event.preventDefault(); mutation.mutate(); }}>
        <SheetBody className="grid content-start gap-5">
        <div className="space-y-2">
          <HelpLabel htmlFor="subtitle-file" label="SRT file" help="A UTF-8 SubRip (.srt) file. Cue numbers are ignored; each cue's timestamps are kept. Up to 10 MB.">File</HelpLabel>
          <Input
            ref={fileInput}
            id="subtitle-file"
            type="file"
            accept=".srt,application/x-subrip,text/plain"
            className="h-auto py-2 file:mr-3 file:rounded-lg file:border-0 file:bg-secondary file:px-3 file:py-1 file:font-heading file:text-sm file:font-bold"
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          />
          {file && <p className="text-xs text-muted-foreground">{file.name} · {(file.size / 1024).toFixed(file.size < 1024 * 1024 ? 0 : 1)} KB</p>}
        </div>
        {!captureSessionId && <div className="space-y-2">
          <HelpLabel label="session" help="Optional. Leave as No Session to send these cues to the ungrouped Inbox. Choosing a Session keeps the whole subtitle import together there.">Session (optional)</HelpLabel>
          <SessionCombobox value={sessionId} onChange={setSessionId} />
        </div>}
        <p className="text-sm leading-relaxed text-muted-foreground">Watermarks and sound cues stay in by default. Filtering them reliably is hard, and deleting a stray cue later is safer than dropping real dialogue.</p>
        </SheetBody>
        <SheetFooter>
          {mutation.isError && <Alert className="mb-3">{mutation.error.message}</Alert>}
          <div className="flex justify-end gap-3">
            <SheetClose asChild><Button type="button" variant="ghost">Cancel</Button></SheetClose>
            <Button type="submit" disabled={!file || mutation.isPending}>{mutation.isPending ? "Reading subtitles…" : "Queue import"}</Button>
          </div>
        </SheetFooter>
      </form>
    </SheetContent>
  </Sheet>;
}
