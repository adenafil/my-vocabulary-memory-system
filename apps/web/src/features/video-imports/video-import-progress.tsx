import { FilmStrip } from "@phosphor-icons/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { VideoImport } from "@/types/api";
import { cancelVideoImport, listVideoImports, retryVideoImport, runVideoImport } from "./video-import-api";

const REFRESH_INTERVAL_MS = 5_000;
const ACTIVE_STATUSES = new Set<VideoImport["status"]>(["queued", "preparing", "processing"]);

export function VideoImportProgress({ captureSessionId }: { captureSessionId?: string }) {
  const queryClient = useQueryClient();
  const queryKey = ["video-imports", captureSessionId ?? "all"];
  const query = useQuery({
    queryKey,
    queryFn: () => listVideoImports(captureSessionId ? { captureSessionId } : undefined),
    refetchInterval: (result) => (result.state.data?.imports ?? []).some((item) =>
      ACTIVE_STATUSES.has(item.status) && (captureSessionId ? item.captureSessionId === captureSessionId : item.captureSessionId === null))
      ? REFRESH_INTERVAL_MS
      : false,
  });
  const [removeFrames, setRemoveFrames] = useState<Record<string, boolean>>({});
  const [pendingId, setPendingId] = useState<string | null>(null);
  const lastSignature = useRef("");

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
    const imports = query.data?.imports ?? [];
    const signature = imports
      .map((item) => `${item.id}:${item.status}:${item.processedCues}:${item.failedCues}:${item.sourceDeletedAt ?? ""}`)
      .join("|");
    if (lastSignature.current && signature !== lastSignature.current) refreshSurrounding();
    lastSignature.current = signature;
    // refreshSurrounding is stable for the lifetime of this component.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query.data]);

  const cancel = async (item: VideoImport) => {
    setPendingId(item.id);
    try {
      await cancelVideoImport(item.id, removeFrames[item.id] === true);
      await queryClient.invalidateQueries({ queryKey });
      await queryClient.invalidateQueries({ queryKey: ["video-files"] });
      refreshSurrounding();
      toast.success(
        removeFrames[item.id]
          ? "Video import canceled. Frames created so far are being removed."
          : `Video import canceled. Frames already in ${destinationName(item)} stay there.`,
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The video import could not be canceled.");
    } finally {
      setPendingId(null);
    }
  };

  const retry = async (item: VideoImport) => {
    setPendingId(item.id);
    try {
      await retryVideoImport(item.id);
      await queryClient.invalidateQueries({ queryKey });
      toast.success(
        item.sourceKind === "youtube_url"
          ? "The YouTube import is queued again. The worker will pick it up shortly."
          : "Failed cues are queued again. The worker will pick them up shortly.",
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The failed cues could not be retried.");
    } finally {
      setPendingId(null);
    }
  };

  const runNow = async (item: VideoImport) => {
    setPendingId(item.id);
    try {
      await runVideoImport(item.id);
      await queryClient.invalidateQueries({ queryKey });
      toast.success("Run requested. The worker starts as soon as it is free.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The video import could not be started.");
    } finally {
      setPendingId(null);
    }
  };

  const imports = (query.data?.imports ?? []).filter((item) => {
    const inScope = captureSessionId ? item.captureSessionId === captureSessionId : item.captureSessionId === null;
    if (!inScope) return false;
    if (ACTIVE_STATUSES.has(item.status)) return true;
    if (item.status === "failed") return true;
    // A completed import stays only while it still has cues to retry.
    return item.status === "completed" && item.failedCues > 0;
  });
  if (imports.length === 0) return null;

  return <section className="mt-6 rounded-2xl border-2 border-ink bg-card p-4 shadow-hard-sm" aria-label="Video import progress">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2"><FilmStrip weight="bold" /><h2 className="font-heading text-sm font-bold">Frames from video</h2></div>
      <Badge>Runs on request</Badge>
    </div>
    <div className="mt-4 grid min-w-0 grid-cols-1 gap-3">
      {imports.map((item) => {
        const percent = item.totalCues > 0 ? Math.min(100, Math.round((item.processedCues / item.totalCues) * 100)) : 0;
        const active = ACTIVE_STATUSES.has(item.status);
        const retryable = (item.failedCues > 0 || item.sourceKind === "youtube_url")
          && (item.status === "completed" || item.status === "failed")
          && (item.sourceKind === "youtube_url" || !item.sourceDeletedAt);
        const createdFrames = Math.max(0, item.processedCues - item.failedCues - item.skippedCues);
        return <div key={item.id} className="min-w-0 rounded-xl border-2 border-ink/20 bg-muted/40 p-3">
          <div className="flex min-w-0 items-baseline justify-between gap-2">
            <p className="min-w-0 flex-1 truncate font-semibold" title={item.sourceFilename}>{item.sourceTitle || item.sourceFilename}</p>
            <p className="shrink-0 font-mono text-xs uppercase tracking-wider text-muted-foreground">
              {item.totalCues > 0 ? `${item.processedCues} / ${item.totalCues}` : statusLabel(item)}
            </p>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full border border-ink bg-input" role="progressbar" aria-valuemin={0} aria-valuemax={Math.max(1, item.totalCues)} aria-valuenow={item.processedCues} aria-label={`${item.sourceFilename} import progress`}>
            <div className="h-full bg-sticker-lime transition-[width]" style={{ width: `${percent}%` }} />
          </div>
          <p className="mt-2 min-w-0 text-xs text-muted-foreground">
            {item.sessionName ?? "No Session"} · {subtitleLabel(item)} · {statusCopy(item, createdFrames)}
          </p>
          {item.errorMessage && !active && <p className="mt-2 break-words text-xs font-semibold text-destructive">{item.errorMessage}</p>}
          {active && <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={removeFrames[item.id] === true}
                onChange={(event) => setRemoveFrames((current) => ({ ...current, [item.id]: event.target.checked }))}
                className="size-4 accent-current"
              />
              Also remove frames created so far
            </label>
            <div className="grid w-full grid-cols-1 gap-2 sm:flex sm:w-auto sm:flex-row">
              {item.status === "queued" && <Button
                type="button"
                size="sm"
                disabled={pendingId === item.id || item.runRequestedAt !== null}
                onClick={() => void runNow(item)}
              >
                {item.runRequestedAt !== null
                  ? "Starting…"
                  : pendingId === item.id
                    ? "Requesting…"
                    : "Run now"}
              </Button>}
              <Button asChild type="button" variant="ghost" size="sm"><Link to={destinationPath(item)}>{destinationAction(item)}</Link></Button>
              <Button type="button" variant="ghost" size="sm" disabled={pendingId === item.id} onClick={() => void cancel(item)}>
                {pendingId === item.id ? "Stopping…" : "Cancel import"}
              </Button>
            </div>
          </div>}
          {!active && <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 text-xs text-muted-foreground">
              {item.failedCues > 0
                ? `${item.failedCues} failed · ${sourceStateCopy(item)}`
                : item.sourceKind === "youtube_url" && item.status === "failed"
                  ? "Download or caption check failed · retry downloads again"
                  : isMomentImport(item)
                    ? `${createdFrames} timestamped moment${createdFrames === 1 ? "" : "s"} in ${destinationName(item)}`
                    : `${createdFrames} frame${createdFrames === 1 ? "" : "s"} in ${destinationName(item)}`}
            </p>
            <div className="grid w-full grid-cols-1 gap-2 sm:flex sm:w-auto sm:flex-row">
              <Button asChild type="button" variant="ghost" size="sm"><Link to={destinationPath(item)}>{destinationAction(item)}</Link></Button>
              {retryable && <Button type="button" variant="secondary" size="sm" disabled={pendingId === item.id} onClick={() => void retry(item)}>
                {pendingId === item.id ? "Retrying…" : item.failedCues > 0 ? "Retry failed" : "Retry import"}
              </Button>}
            </div>
          </div>}
        </div>;
      })}
    </div>
  </section>;
}

function subtitleLabel(item: VideoImport): string {
  if (item.subtitleSource === "youtube") {
    return `YouTube · ${item.subtitleOrigin === "auto" ? "auto-generated" : "creator"} captions`
      + (item.subtitleLanguage ? ` · ${item.subtitleLanguage}` : "")
      + (item.totalCues > 0 ? ` · ${item.totalCues.toLocaleString("en-US")} cues` : "")
      + (isMomentImport(item) ? " · timestamp only" : "");
  }
  if (item.subtitleSource === "embedded") {
    return `Track ${item.subtitleTrackIndex ?? "?"}`
      + (item.subtitleLanguage ? ` · ${item.subtitleLanguage}` : "")
      + (item.totalCues > 0 ? ` · ${item.totalCues.toLocaleString("en-US")} cues` : "");
  }
  return item.subtitleFilename ?? "Uploaded SRT";
}

function sourceStateCopy(item: VideoImport): string {
  if (item.sourceKind === "youtube_url") {
    return item.sourceDeletedAt ? "download cleaned up; retry downloads again" : "download kept for retry";
  }
  return item.sourceDeletedAt ? "source already deleted" : "source kept for retry";
}

function statusLabel(item: VideoImport): string {
  switch (item.status) {
    case "queued": return "Queued";
    case "preparing": return "Preparing";
    case "processing": return "Processing";
    case "completed": return "Done";
    case "failed": return "Failed";
    case "canceled": return "Stopped";
  }
}

function statusCopy(item: VideoImport, createdFrames: number): string {
  switch (item.status) {
    case "queued": return item.runRequestedAt !== null
      ? "Run requested. Starting as soon as the worker is free."
      : item.sourceKind === "youtube_url"
        ? isMomentImport(item)
          ? "Waiting for the nightly run. Only captions will be read; no video download."
          : "Waiting for the nightly run. Use Run now to download and start it sooner."
        : "Waiting for the nightly run. Use Run now to start it sooner.";
    case "preparing": return item.sourceKind === "youtube_url"
      ? isMomentImport(item)
        ? "Reading captions only. No video download."
        : "Reading captions and downloading the video…"
      : "Reading subtitles…";
    case "processing": return item.sourceKind === "youtube_url"
      ? isMomentImport(item)
        ? "Writing timestamped moments. Stills can be generated later."
        : "Extracting stills in order. The download is deleted after a clean run."
      : "Extracting stills in order. The next run resumes if it stops.";
    case "completed": return isMomentImport(item)
      ? `${createdFrames} timestamped moment${createdFrames === 1 ? "" : "s"} in ${destinationName(item)}${item.failedCues > 0 ? ` · ${item.failedCues} failed` : ""}.`
      : `${createdFrames} frame${createdFrames === 1 ? "" : "s"} in ${destinationName(item)}${item.failedCues > 0 ? ` · ${item.failedCues} failed` : ""}.`;
    case "failed": return item.sourceKind === "youtube_url"
      ? "Import failed. Retry to check the captions and download again."
      : "Import failed. Source kept for retry.";
    case "canceled": return isMomentImport(item)
      ? `Stopped. ${createdFrames} timestamped moment${createdFrames === 1 ? "" : "s"} stay in ${destinationName(item)}.`
      : `Stopped. ${createdFrames} frame${createdFrames === 1 ? "" : "s"} stay in ${destinationName(item)}.`;
  }
}

function isMomentImport(item: VideoImport): boolean {
  return item.sourceKind === "youtube_url" && !item.captureFrames;
}

function destinationName(item: VideoImport): string {
  return item.captureSessionId ? item.sessionName ?? "this session" : "your Inbox";
}

function destinationPath(item: VideoImport): string {
  return item.captureSessionId ? `/sessions/${item.captureSessionId}` : "/inbox";
}

function destinationAction(item: VideoImport): string {
  return item.captureSessionId ? "Open session" : "Open Inbox";
}
