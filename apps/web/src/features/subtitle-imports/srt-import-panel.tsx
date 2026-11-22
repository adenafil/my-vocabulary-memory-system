import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { HelpLabel } from "@/components/ui/field-help";
import { Input } from "@/components/ui/input";
import { SheetBody, SheetFooter } from "@/components/ui/sheet";
import { SessionCombobox } from "@/features/sessions/session-combobox";
import { uploadSubtitleFile } from "./subtitle-import-api";

type SrtImportPanelProps = {
  captureSessionId?: string | undefined;
  onClose: () => void;
  sourcePicker?: ReactNode;
};

export function SrtImportPanel({ captureSessionId, onClose, sourcePicker }: SrtImportPanelProps) {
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
      setFile(null);
      setSessionId(null);
      if (fileInput.current) fileInput.current.value = "";
      onClose();
    },
  });

  return <form noValidate className="flex min-h-0 flex-1 flex-col" onSubmit={(event) => { event.preventDefault(); mutation.mutate(); }}>
    <SheetBody className="grid content-start gap-5">
      {sourcePicker}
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
        <HelpLabel htmlFor="srt-session" label="session" help="Optional. Leave as No Session to send these cues to the ungrouped Inbox. Choosing a Session keeps the whole subtitle import together there.">Session (optional)</HelpLabel>
        <SessionCombobox id="srt-session" label="Session (optional)" value={sessionId} onChange={setSessionId} />
      </div>}
      <p className="text-sm leading-relaxed text-muted-foreground">Watermarks and sound cues stay in by default. Filtering them reliably is hard, and deleting a stray cue later is safer than dropping real dialogue.</p>
    </SheetBody>
    <SheetFooter>
      {mutation.isError && <Alert className="mb-3">{mutation.error.message}</Alert>}
      <div className="flex justify-end gap-3">
        <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={!file || mutation.isPending}>{mutation.isPending ? "Reading subtitles…" : "Queue import"}</Button>
      </div>
    </SheetFooter>
  </form>;
}
