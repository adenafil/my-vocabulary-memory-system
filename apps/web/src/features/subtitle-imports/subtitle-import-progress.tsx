import { Subtitles } from "@phosphor-icons/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cancelSubtitleImport, listActiveSubtitleImports } from "./subtitle-import-api";

const REFRESH_INTERVAL_MS = 3_000;
const SURROUNDING_REFRESH_MS = 10_000;

export function SubtitleImportProgress({ captureSessionId }: { captureSessionId?: string }) {
  const queryClient = useQueryClient();
  const queryKey = ["subtitle-imports", captureSessionId ?? "all"];
  const active = useQuery({
    queryKey,
    queryFn: () => listActiveSubtitleImports(captureSessionId ? { captureSessionId } : undefined),
    refetchInterval: (query) => (query.state.data?.imports.length ?? 0) > 0 ? REFRESH_INTERVAL_MS : false,
  });
  const lastRefresh = useRef(0);
  const lastImported = useRef(-1);
  const hadActiveImport = useRef(false);

  const refreshSurrounding = () => {
    void Promise.all([
      queryClient.invalidateQueries({ queryKey: ["captures"] }),
      queryClient.invalidateQueries({ queryKey: ["capture-counts"] }),
      queryClient.invalidateQueries({ queryKey: ["sessions"] }),
      queryClient.invalidateQueries({ queryKey: ["session-detail"] }),
      queryClient.invalidateQueries({ queryKey: ["stats-activity"] }),
    ]);
  };

  useEffect(() => {
    const imports = active.data?.imports ?? [];
    if (imports.length === 0) {
      if (hadActiveImport.current) {
        hadActiveImport.current = false;
        refreshSurrounding();
      }
      return;
    }

    hadActiveImport.current = true;
    const imported = imports.reduce((sum, item) => sum + item.importedCues, 0);
    const now = Date.now();
    if (lastImported.current < 0 || (imported !== lastImported.current && now - lastRefresh.current >= SURROUNDING_REFRESH_MS)) {
      lastImported.current = imported;
      lastRefresh.current = now;
      refreshSurrounding();
    }
    // refreshSurrounding is stable for the lifetime of this component.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active.data]);

  const cancel = async (id: string) => {
    try {
      await cancelSubtitleImport(id);
      await queryClient.invalidateQueries({ queryKey });
      toast.success("Subtitle import canceled. Cues already in the Inbox stay there.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The subtitle import could not be canceled.");
    }
  };

  const imports = active.data?.imports ?? [];
  if (imports.length === 0) return null;

  return <section className="mt-6 rounded-2xl border-2 border-ink bg-card p-4 shadow-hard-sm" aria-label="Subtitle import progress">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2"><Subtitles weight="bold" /><h2 className="font-heading text-sm font-bold">Subtitles are arriving</h2></div>
      <Badge>About 30 cues / minute</Badge>
    </div>
    <div className="mt-4 grid gap-3">
      {imports.map((subtitleImport) => {
        const percent = Math.min(100, Math.round((subtitleImport.importedCues / subtitleImport.totalCues) * 100));
        return <div key={subtitleImport.id} className="rounded-xl border-2 border-ink/20 bg-muted/40 p-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="min-w-0 truncate font-semibold">{subtitleImport.originalFilename}</p>
            <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">{subtitleImport.importedCues} / {subtitleImport.totalCues}</p>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full border border-ink bg-input" role="progressbar" aria-valuemin={0} aria-valuemax={subtitleImport.totalCues} aria-valuenow={subtitleImport.importedCues} aria-label={`${subtitleImport.originalFilename} import progress`}>
            <div className="h-full bg-sticker-lime transition-[width]" style={{ width: `${percent}%` }} />
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">{subtitleImport.sessionName ?? "No Session"} · queued in order</p>
            <Button type="button" variant="ghost" size="sm" onClick={() => void cancel(subtitleImport.id)}>Cancel import</Button>
          </div>
        </div>;
      })}
    </div>
  </section>;
}
