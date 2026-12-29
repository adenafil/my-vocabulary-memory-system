import { ExternalLink, CircleCheck, Download, LoaderCircle, CircleExclamationPoint } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { HelpLabel } from "@/components/ui/field-help";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SheetBody, SheetFooter } from "@/components/ui/sheet";
import { SessionCombobox } from "@/features/sessions/session-combobox";
import { ApiError } from "@/lib/api-client";
import { formatSubtitleTime } from "@/lib/utils";
import type { VideoImport, VideoSubtitleTrack } from "@/types/api";
import { isForcedLike, isSparseSubtitle, pickSubtitleTrack, trackLabel } from "../subtitle-preference";
import { disposeSubtitleEngine, extractEmbeddedSrt, listEmbeddedTracks, type SubtitleEngineProgress } from "./embedded-subtitles";
import {
  buildSubtitleZip,
  extractAllSubtitles,
  subtitleZipName,
  type ExtractAllSubtitlesProgress,
  type ExtractAllSubtitlesResult,
} from "./extract-all-subtitles";
import {
  closeLocalVideo,
  openLocalFrameSource,
  openLocalVideo,
  probeLocalVideo,
  type LocalFrameSource,
  type LocalVideo,
  type PlannedFrameCapture,
} from "./frame-extractor";
import { cancelRemoteImport, getRemoteImport, listRemoteCues } from "./phone-import-api";
import { defaultDeviceName, newClientRequestIdFor, runPhoneImport, type PhoneImportProgress } from "./phone-import-runner";
import {
  clearPhoneImportRequest,
  clearPhoneImportState,
  loadPhoneImportRequest,
  loadPhoneImportState,
  requestMatchesFile,
  savePhoneImportRequest,
  savePhoneImportState,
  stateMatchesFile,
  type PhoneImportState,
} from "./phone-import-state";
import { MAX_SRT_BYTES, summarizeSrt } from "./srt-summary";
import { planSrtFrameCaptures } from "./srt-sample-times";
import type { SubtitleSummary } from "../subtitle-preference";

const MAX_VIDEO_WIDTH = 1_920;
const MAX_VIDEO_HEIGHT = 1_080;

type Stage = "setup" | "running" | "done";
type FilmStatus = "idle" | "opening" | "checking" | "ready" | "error";
type TracksStatus = "idle" | "loading" | "ready" | "error";
type SubtitleStatus = "idle" | "reading" | "ready" | "error";

type FilmMeta = {
  durationMs: number;
  width: number;
  height: number;
};

type PreparedSubtitle = {
  blob: Blob;
  filename: string;
  summary: SubtitleSummary;
  trackIndex: number | null;
};

export type PhoneImportPanelHandle = {
  isActive: () => boolean;
  cancelImport: () => Promise<void>;
};

type PhoneImportPanelProps = {
  captureSessionId?: string | undefined;
  onClose: () => void;
  sourcePicker?: ReactNode;
  ref?: Ref<PhoneImportPanelHandle>;
};

export function PhoneImportPanel({ captureSessionId, onClose, sourcePicker, ref }: PhoneImportPanelProps) {
  const [stage, setStage] = useState<Stage>("setup");
  const [active, setActive] = useState(false);
  const [stopping, setStopping] = useState(false);

  const [film, setFilm] = useState<File | null>(null);
  const [filmMeta, setFilmMeta] = useState<FilmMeta | null>(null);
  const [filmStatus, setFilmStatus] = useState<FilmStatus>("idle");
  const [filmError, setFilmError] = useState<string | null>(null);
  const [filmTooLarge, setFilmTooLarge] = useState(false);

  const [subtitleMode, setSubtitleMode] = useState<"embedded" | "upload">("embedded");
  const [tracks, setTracks] = useState<VideoSubtitleTrack[]>([]);
  const [tracksStatus, setTracksStatus] = useState<TracksStatus>("idle");
  const [tracksError, setTracksError] = useState<string | null>(null);
  const [trackIndex, setTrackIndex] = useState<number | null>(null);
  const [trackCueCounts, setTrackCueCounts] = useState<Record<number, number>>({});
  const [embeddedSubtitle, setEmbeddedSubtitle] = useState<PreparedSubtitle | null>(null);
  const [embeddedStatus, setEmbeddedStatus] = useState<SubtitleStatus>("idle");
  const [embeddedError, setEmbeddedError] = useState<string | null>(null);
  const [tracksProgress, setTracksProgress] = useState<SubtitleEngineProgress | null>(null);
  const [embeddedProgress, setEmbeddedProgress] = useState<SubtitleEngineProgress | null>(null);

  const [extractAllStatus, setExtractAllStatus] = useState<"idle" | "extracting" | "ready" | "error">("idle");
  const [extractAllProgress, setExtractAllProgress] = useState<ExtractAllSubtitlesProgress | null>(null);
  const [extractAllResult, setExtractAllResult] = useState<ExtractAllSubtitlesResult | null>(null);
  const [extractAllError, setExtractAllError] = useState<string | null>(null);

  const [srtFile, setSrtFile] = useState<File | null>(null);
  const [srtSummary, setSrtSummary] = useState<SubtitleSummary | null>(null);
  const [srtStatus, setSrtStatus] = useState<SubtitleStatus>("idle");
  const [srtError, setSrtError] = useState<string | null>(null);

  const [sessionId, setSessionId] = useState<string | null>(null);
  const [sourceTitle, setSourceTitle] = useState("");
  const [offsetMs, setOffsetMs] = useState("0");
  const [alreadyHardsubbed, setAlreadyHardsubbed] = useState(false);

  const [progress, setProgress] = useState<PhoneImportProgress | null>(null);
  const [runResult, setRunResult] = useState<VideoImport | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [removeFrames, setRemoveFrames] = useState(false);

  const [resumeState, setResumeState] = useState<PhoneImportState | null>(null);
  const [resumeRecord, setResumeRecord] = useState<VideoImport | null>(null);
  const [resumeChecking, setResumeChecking] = useState(false);
  const [resumeFileError, setResumeFileError] = useState<string | null>(null);

  const queryClient = useQueryClient();
  const filmInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<LocalVideo | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const progressRef = useRef<PhoneImportProgress | null>(null);
  const activeRef = useRef(false);
  const cancelRequestedRef = useRef(false);
  const removeFramesRef = useRef(false);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const filmTokenRef = useRef(0);
  const tracksTokenRef = useRef(0);
  const embeddedTokenRef = useRef(0);
  const extractAllTokenRef = useRef(0);
  const srtTokenRef = useRef(0);
  const awaitingResumeFileRef = useRef(false);
  const pendingCreateRef = useRef<string | null>(null);
  const cancelRunRef = useRef<() => Promise<void>>(async () => {});

  const selectedTrack = tracks.find((track) => track.index === trackIndex) ?? null;
  const selectedTrackCueCount = trackIndex !== null ? trackCueCounts[trackIndex] ?? null : null;
  const selectedTrackText = selectedTrack
    ? trackOptionLabel(selectedTrack, selectedTrackCueCount ?? undefined)
    : null;
  const subtitleBusy = tracksStatus === "loading" || embeddedStatus === "reading";
  const subtitleEngineDownloading = tracksProgress?.phase === "downloading"
    || embeddedProgress?.phase === "downloading";
  const matroskaFilm = film !== null && isMatroskaFile(film);
  const chosenSubtitle: PreparedSubtitle | null = subtitleMode === "embedded"
    ? embeddedSubtitle
    : srtFile && srtSummary
      ? { blob: srtFile, filename: srtFile.name, summary: srtSummary, trackIndex: null }
      : null;
  const subtitleSummary = chosenSubtitle?.summary ?? null;
  const sparseSubtitle = subtitleSummary && filmMeta
    ? isSparseSubtitle(subtitleSummary, filmMeta.durationMs)
    : false;
  const forcedTrackSelected = subtitleMode === "embedded"
    && selectedTrack !== null
    && isForcedLike(selectedTrack);
  const canStart = Boolean(film)
    && filmStatus === "ready"
    && !filmTooLarge
    && Boolean(chosenSubtitle)
    && !active;
  const destination = captureSessionId ?? sessionId;
  const destinationPath = destination ? `/sessions/${destination}` : "/inbox";
  const destinationName = destination ? "the Session" : "the Inbox";

  useEffect(() => {
    const saved = loadPhoneImportState();
    if (!saved) {
      setResumeState(null);
      setResumeRecord(null);
      return;
    }

    setResumeState(saved);
    setResumeChecking(true);
    let cancelled = false;
    void getRemoteImport(saved.importId)
      .then(({ import: record }) => {
        if (cancelled) return;
        setResumeRecord(record);
        if (!isResumable(record)) {
          clearPhoneImportState();
          setResumeState(null);
        }
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        if (error instanceof ApiError && (error.status === 404 || error.status === 403)) {
          clearPhoneImportState();
          setResumeState(null);
          setResumeRecord(null);
        }
      })
      .finally(() => {
        if (!cancelled) setResumeChecking(false);
      });

    return () => {
      cancelled = true;
    };
    // The panel is mounted only while "From this device" is the chosen source.
  }, []);

  useEffect(() => {
    cancelRunRef.current = cancelRun;
  });

  useImperativeHandle(ref, () => ({
    isActive: () => activeRef.current,
    cancelImport: () => cancelRunRef.current(),
  }), []);

  useEffect(() => {
    if (!active) return;
    const reacquire = () => {
      if (document.visibilityState === "visible") void acquireWakeLock();
    };
    document.addEventListener("visibilitychange", reacquire);
    return () => {
      document.removeEventListener("visibilitychange", reacquire);
      void releaseWakeLock();
    };
    // acquireWakeLock/releaseWakeLock are stable for this component instance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  useEffect(() => () => {
    abortRef.current?.abort();
    if (videoRef.current) closeLocalVideo(videoRef.current);
    videoRef.current = null;
    void releaseWakeLock();
    void disposeSubtitleEngine();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function acquireWakeLock() {
    if (!("wakeLock" in navigator) || wakeLockRef.current) return;
    try {
      wakeLockRef.current = await navigator.wakeLock.request("screen");
      wakeLockRef.current.addEventListener("release", () => {
        wakeLockRef.current = null;
      }, { once: true });
    } catch {
      // The browser can refuse the lock; the screen note still asks the user
      // to keep the tab open.
    }
  }

  async function releaseWakeLock() {
    const current = wakeLockRef.current;
    wakeLockRef.current = null;
    if (!current) return;
    try {
      await current.release();
    } catch {
      // Already released by the browser.
    }
  }

  function releaseVideo() {
    if (!videoRef.current) return;
    closeLocalVideo(videoRef.current);
    videoRef.current = null;
  }

  function resetSubtitles() {
    tracksTokenRef.current += 1;
    embeddedTokenRef.current += 1;
    srtTokenRef.current += 1;
    setTracks([]);
    setTracksStatus("idle");
    setTracksError(null);
    setTrackIndex(null);
    setTrackCueCounts({});
    setEmbeddedSubtitle(null);
    setEmbeddedStatus("idle");
    setEmbeddedError(null);
    setTracksProgress(null);
    setEmbeddedProgress(null);
    extractAllTokenRef.current += 1;
    setExtractAllStatus("idle");
    setExtractAllProgress(null);
    setExtractAllResult(null);
    setExtractAllError(null);
    setSrtFile(null);
    setSrtSummary(null);
    setSrtStatus("idle");
    setSrtError(null);
  }

  async function loadFilm(file: File): Promise<LocalVideo> {
    const token = ++filmTokenRef.current;
    releaseVideo();
    resetSubtitles();
    setFilm(file);
    setFilmMeta(null);
    setFilmStatus("opening");
    setFilmError(null);
    setFilmTooLarge(false);
    setSourceTitle(defaultTitle(file.name));
    setRunError(null);
    setRunResult(null);
    setProgress(null);
    progressRef.current = null;

    const opened = await openLocalVideo(file);
    if (token !== filmTokenRef.current) {
      closeLocalVideo(opened);
      throw staleOperation();
    }

    videoRef.current = opened;
    setFilmMeta({ durationMs: opened.durationMs, width: opened.width, height: opened.height });

    if (opened.width > MAX_VIDEO_WIDTH || opened.height > MAX_VIDEO_HEIGHT) {
      setFilmTooLarge(true);
      setFilmStatus("error");
      setFilmError(
        `${opened.width} × ${opened.height} is above the ${MAX_VIDEO_WIDTH} × ${MAX_VIDEO_HEIGHT} limit. `
        + "Use the Termux importer for larger films.",
      );
      throw new Error("This film is larger than the supported frame size.");
    }

    setFilmStatus("checking");
    try {
      await probeLocalVideo(opened);
    } catch (error) {
      if (token === filmTokenRef.current) {
        setFilmStatus("error");
        setFilmError(errorMessage(error));
      }
      throw error;
    }

    if (token !== filmTokenRef.current) throw staleOperation();
    setFilmStatus("ready");
    return opened;
  }

  async function chooseFilm(file: File) {
    awaitingResumeFileRef.current = false;
    try {
      await loadFilm(file);
    } catch (error) {
      if (isStaleOperation(error)) return;
      // loadFilm already explains the failure in the UI.
    }
  }

  async function checkDecodeAgain() {
    const video = videoRef.current;
    if (!video) return;
    const token = filmTokenRef.current;
    setFilmStatus("checking");
    setFilmError(null);
    try {
      await probeLocalVideo(video);
      if (token !== filmTokenRef.current) return;
      setFilmStatus("ready");
    } catch (error) {
      if (token !== filmTokenRef.current) return;
      setFilmStatus("error");
      setFilmError(errorMessage(error));
    }
  }

  async function readEmbeddedTracks() {
    if (!film) return;
    const currentFilm = film;
    const token = ++tracksTokenRef.current;
    setTracksStatus("loading");
    setTracksError(null);
    setTracksProgress(null);
    try {
      const found = await listEmbeddedTracks(currentFilm, (next) => {
        if (token === tracksTokenRef.current) setTracksProgress(next);
      });
      if (token !== tracksTokenRef.current) return;
      setTracks(found);
      setTracksStatus("ready");
      const preferred = pickSubtitleTrack(found);
      setTrackIndex(preferred?.index ?? null);
      if (preferred) {
        void prepareEmbeddedTrack(currentFilm, preferred.index);
      }
    } catch (error) {
      if (token !== tracksTokenRef.current) return;
      setTracksStatus("error");
      setTracksError(errorMessage(error));
    } finally {
      if (token === tracksTokenRef.current) setTracksProgress(null);
    }
  }

  async function prepareEmbeddedTrack(file: File, index: number) {
    const token = ++embeddedTokenRef.current;
    setEmbeddedStatus("reading");
    setEmbeddedError(null);
    setEmbeddedSubtitle(null);
    setEmbeddedProgress(null);
    try {
      const result = await extractEmbeddedSrt(file, index, (next) => {
        if (token === embeddedTokenRef.current) setEmbeddedProgress(next);
      });
      if (token !== embeddedTokenRef.current) return;

      const blob = new Blob([result.text], { type: "application/x-subrip" });
      if (blob.size > MAX_SRT_BYTES) {
        throw new Error("This subtitle track is larger than the 10 MB limit. Use an external SRT instead.");
      }
      const summary = summarizeSrt(result.text);
      if (summary.cueCount === 0) {
        throw new Error("This subtitle track did not produce any usable cues. Choose another track or an external SRT.");
      }

      setEmbeddedSubtitle({ blob, filename: result.filename, summary, trackIndex: index });
      setTrackCueCounts((current) => ({ ...current, [index]: summary.cueCount }));
      setEmbeddedStatus("ready");
    } catch (error) {
      if (token !== embeddedTokenRef.current) return;
      setEmbeddedStatus("error");
      setEmbeddedError(errorMessage(error));
    } finally {
      if (token === embeddedTokenRef.current) setEmbeddedProgress(null);
    }
  }

  function changeTrack(value: string) {
    const index = Number(value);
    setTrackIndex(index);
    setEmbeddedSubtitle(null);
    setEmbeddedStatus("idle");
    setEmbeddedError(null);
    if (film) void prepareEmbeddedTrack(film, index);
  }

  async function extractAllFilmSubtitles() {
    if (!film || filmStatus !== "ready" || extractAllStatus === "extracting") return;
    const currentFilm = film;
    const token = ++extractAllTokenRef.current;
    setExtractAllStatus("extracting");
    setExtractAllProgress(null);
    setExtractAllResult(null);
    setExtractAllError(null);
    try {
      const result = await extractAllSubtitles(currentFilm, (next) => {
        if (token === extractAllTokenRef.current) setExtractAllProgress(next);
      });
      if (token !== extractAllTokenRef.current) return;
      if (result.files.length === 0) {
        throw new Error(
          result.skipped[0]
            ? `No SRT files could be extracted. ${result.skipped[0].message}`
            : "This file has no text subtitle tracks to extract.",
        );
      }
      setExtractAllResult(result);
      setExtractAllStatus("ready");
      downloadBlob(
        new Blob([buildSubtitleZip(result.files)], { type: "application/zip" }),
        subtitleZipName(currentFilm.name),
      );
    } catch (error) {
      if (token !== extractAllTokenRef.current) return;
      setExtractAllStatus("error");
      setExtractAllError(errorMessage(error));
    } finally {
      if (token === extractAllTokenRef.current) setExtractAllProgress(null);
    }
  }

  async function chooseSrt(file: File | null) {
    const token = ++srtTokenRef.current;
    setSrtFile(file);
    setSrtSummary(null);
    setSrtError(null);
    setSrtStatus(file ? "reading" : "idle");
    if (!file) return;

    if (file.size > MAX_SRT_BYTES) {
      setSrtStatus("error");
      setSrtError(`This SRT is ${formatSize(file.size)}. The limit is 10 MB.`);
      return;
    }

    try {
      const text = await file.text();
      if (token !== srtTokenRef.current) return;
      const summary = summarizeSrt(text);
      if (summary.cueCount === 0) {
        setSrtStatus("error");
        setSrtError("No usable cues were found in this SRT. Check that it is a SubRip file with valid timestamps.");
        return;
      }
      setSrtSummary(summary);
      setSrtStatus("ready");
    } catch (error) {
      if (token !== srtTokenRef.current) return;
      setSrtStatus("error");
      setSrtError(errorMessage(error));
    }
  }

  async function claimImportRequestId(file: File, deviceName: string): Promise<string> {
    const pending = loadPhoneImportRequest();
    if (pending && requestMatchesFile(pending, file, deviceName)) {
      return pending.clientRequestId;
    }
    const clientRequestId = await newClientRequestIdFor(file, deviceName);
    savePhoneImportRequest({
      clientRequestId,
      filename: file.name,
      size: file.size,
      lastModified: file.lastModified,
      deviceName,
      savedAt: new Date().toISOString(),
    });
    return clientRequestId;
  }

  async function beginRun(existingImportId: string | null, runFile: File, video: LocalVideo) {
    if (activeRef.current) return;
    const subtitle = subtitleMode === "embedded" ? embeddedSubtitle : chosenSubtitle;
    if (!existingImportId && !subtitle) {
      setRunError("Choose a subtitle source before starting.");
      return;
    }

    activeRef.current = true;
    cancelRequestedRef.current = false;
    removeFramesRef.current = false;
    setActive(true);
    setStage("running");
    setStopping(false);
    setRunError(null);
    setRunResult(null);
    const initial: PhoneImportProgress = {
      phase: existingImportId ? "starting" : "creating",
      import: null,
      processed: 0,
      total: 0,
      failed: 0,
      message: "",
    };
    progressRef.current = initial;
    setProgress(initial);

    const controller = new AbortController();
    abortRef.current = controller;
    void acquireWakeLock();

    const runOffsetMs = parseOffset(offsetMs);
    const frameSources: Promise<LocalFrameSource>[] = [];
    const ensureFrameSource = () => {
      let source = frameSources[0];
      if (!source) {
        source = (async () => {
          let plannedCaptures: PlannedFrameCapture[] = [];
          try {
            if (subtitle) {
              plannedCaptures = planSrtFrameCaptures(await subtitle.blob.text(), runOffsetMs);
            } else if (existingImportId) {
              plannedCaptures = await planPendingRemoteCaptures(existingImportId, controller.signal);
            }
          } catch (error) {
            if (isAbortError(error)) throw error;
            plannedCaptures = [];
          }
          return openLocalFrameSource(runFile, video, { plannedCaptures });
        })();
        frameSources[0] = source;
      }
      return source;
    };

    try {
      const deviceName = defaultDeviceName();
      const clientRequestId = existingImportId
        ? null
        : await claimImportRequestId(runFile, deviceName);
      pendingCreateRef.current = clientRequestId;
      const result = await runPhoneImport({
        plan: {
          file: runFile,
          srt: subtitle?.blob ?? new Blob([], { type: "application/x-subrip" }),
          srtFilename: subtitle?.filename ?? `${runFile.name.replace(/\.[^.]+$/, "")}.srt`,
          sourceTitle: sourceTitle.trim() || null,
          captureSessionId: captureSessionId ?? sessionId ?? null,
          offsetMs: runOffsetMs,
          burnSubtitle: !alreadyHardsubbed,
          subtitleTrackIndex: subtitleMode === "embedded" ? trackIndex : null,
          subtitleLanguage: subtitleMode === "embedded" ? selectedTrack?.language ?? null : null,
          deviceName,
          ...(clientRequestId ? { clientRequestId } : {}),
        },
        captureFrame: async (timeMs, endMs) => (await ensureFrameSource()).capture(timeMs, endMs),
        onProgress: (next) => {
          progressRef.current = next;
          setProgress(next);
          if (next.import) {
            if (pendingCreateRef.current) {
              clearPhoneImportRequest();
              pendingCreateRef.current = null;
            }
            savePhoneImportState({
              importId: next.import.id,
              filename: runFile.name,
              size: runFile.size,
              lastModified: runFile.lastModified,
              sourceTitle: next.import.sourceTitle,
              savedAt: new Date().toISOString(),
            });
          }
          if (next.phase === "completed" && next.failed === 0) {
            clearPhoneImportState();
            setResumeState(null);
            setResumeRecord(null);
          }
          if (cancelRequestedRef.current && next.import) {
            void cancelRemoteImport(next.import.id, removeFramesRef.current).catch(() => undefined);
            controller.abort();
          }
        },
        signal: controller.signal,
        ...(existingImportId ? { existingImportId } : {}),
      });

      setRunResult(result);
      setStage("done");
      await refreshSurrounding();
      if (result.failedCues > 0) {
        toast.error(
          `${result.processedCues - result.failedCues - result.skippedCues} of ${result.totalCues} frames uploaded. `
          + `${result.failedCues} cue${result.failedCues === 1 ? "" : "s"} failed.`,
        );
      } else {
        toast.success(
          `${result.processedCues - result.skippedCues} frame${result.processedCues - result.skippedCues === 1 ? "" : "s"} added to ${destinationName}.`,
        );
      }
    } catch (error) {
      if (isAbortError(error)) return;
      setRunError(errorMessage(error));
      setStage("done");
    } finally {
      activeRef.current = false;
      setActive(false);
      abortRef.current = null;
      for (const source of frameSources) {
        void source.then((frameSource) => frameSource.close()).catch(() => undefined);
      }
      void releaseWakeLock();
    }
  }

  function startImport() {
    const video = videoRef.current;
    if (!film || !video || !canStart) return;
    void beginRun(null, film, video);
  }

  function continueImport() {
    const video = videoRef.current;
    const id = runResult?.id ?? progressRef.current?.import?.id ?? resumeState?.importId ?? null;
    if (!film || !video || !id) return;
    void beginRun(id, film, video);
  }

  async function cancelRun() {
    if (!activeRef.current) return;
    setStopping(true);
    cancelRequestedRef.current = true;
    removeFramesRef.current = removeFrames;
    abortRef.current?.abort();

    const id = progressRef.current?.import?.id;
    if (id) {
      try {
        await cancelRemoteImport(id, removeFrames);
      } catch (error) {
        if (!(error instanceof ApiError && error.code === "VIDEO_IMPORT_NOT_ACTIVE")) {
          toast.error(errorMessage(error));
        }
      }
    }

    clearPhoneImportState();
    pendingCreateRef.current = null;
    setResumeState(null);
    setResumeRecord(null);
    progressRef.current = null;
    setProgress(null);
    setRunResult(null);
    setRunError(null);
    setStage("setup");
    setStopping(false);
    toast.success(
      removeFrames
        ? "Import canceled. Frames created so far are being removed."
        : `Import canceled. Frames already in ${destinationName} stay there.`,
    );
  }

  function discardResume() {
    clearPhoneImportState();
    setResumeState(null);
    setResumeRecord(null);
    setResumeFileError(null);
  }

  function chooseResumeFile() {
    setResumeFileError(null);
    awaitingResumeFileRef.current = true;
    filmInputRef.current?.click();
  }

  async function resumeSavedImport(saved: PhoneImportState, file: File) {
    if (!stateMatchesFile(saved, file)) {
      setResumeFileError(
        `That is not the same file. Choose “${saved.filename}” with the original size and modified time.`,
      );
      return;
    }

    setResumeFileError(null);
    try {
      const video = await loadFilm(file);
      await beginRun(saved.importId, file, video);
    } catch (error) {
      if (isStaleOperation(error)) return;
      // loadFilm already shows the reason.
    }
  }

  function onFilmFileChange(file: File | null) {
    if (!file) return;
    if (awaitingResumeFileRef.current && resumeState) {
      awaitingResumeFileRef.current = false;
      void resumeSavedImport(resumeState, file);
      return;
    }
    awaitingResumeFileRef.current = false;
    void chooseFilm(file);
  }

  async function refreshSurrounding() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["video-imports"] }),
      queryClient.invalidateQueries({ queryKey: ["captures"] }),
      queryClient.invalidateQueries({ queryKey: ["capture-counts"] }),
      queryClient.invalidateQueries({ queryKey: ["sessions"] }),
      queryClient.invalidateQueries({ queryKey: ["session-detail"] }),
      queryClient.invalidateQueries({ queryKey: ["stats-activity"] }),
    ]);
  }

  const createdFrames = runResult
    ? Math.max(0, runResult.processedCues - runResult.failedCues - runResult.skippedCues)
    : 0;
  const progressPercent = progress && progress.total > 0
    ? Math.min(100, Math.round((progress.processed / progress.total) * 100))
    : 0;
  const resumeActive = resumeState
    && (!resumeRecord || isResumable(resumeRecord));

  return <>
    {stage === "setup" && <>
        <SheetBody className="grid content-start gap-5">
          {sourcePicker}
          {resumeActive && resumeState && <section className="rounded-2xl border-2 border-ink bg-sticker-yellow/40 p-4">
            <p className="font-heading text-sm font-bold">Continue import of “{resumeState.filename}”?</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {resumeChecking
                ? "Checking the import on the server…"
                : resumeRecord
                  ? `${resumeRecord.processedCues} of ${resumeRecord.totalCues} cues are already settled. Pick the same film to send the remaining frames.`
                  : "The server could not be reached. You can still pick the film and try to continue."}
            </p>
            {resumeFileError && <Alert className="mt-3">{resumeFileError}</Alert>}
            <div className="mt-3 flex flex-wrap gap-2">
              <Button type="button" size="sm" onClick={chooseResumeFile} disabled={resumeChecking}>
                Choose the same film
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={discardResume}>
                Discard
              </Button>
            </div>
          </section>}

          <div className="space-y-2">
            <HelpLabel htmlFor="phone-film-file" label="film" help="Pick the film from this device's storage. It is read locally and never uploaded. Android may show your files app; choose the same file you used before when resuming.">
              Film
            </HelpLabel>
            <Input
              ref={filmInputRef}
              id="phone-film-file"
              type="file"
              accept="video/*,.mkv,.mp4,.m4v,.mov,.webm"
              className="h-auto py-2 file:mr-3 file:rounded-lg file:border-0 file:bg-secondary file:px-3 file:py-1 file:font-heading file:text-sm file:font-bold"
              onChange={(event) => {
                onFilmFileChange(event.target.files?.[0] ?? null);
                event.target.value = "";
              }}
            />
            {film && <FileCard film={film} meta={filmMeta} status={filmStatus} error={filmError} tooLarge={filmTooLarge} onRetry={checkDecodeAgain} />}
          </div>

          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-bold">Subtitles</legend>
            <label className={`flex cursor-pointer items-start gap-3 rounded-xl border-2 p-3 text-sm ${subtitleMode === "embedded" ? "border-ink bg-sticker-cyan/25" : "border-ink/20 bg-muted/30"}`}>
              <input type="radio" name="phone-subtitle-source" value="embedded" checked={subtitleMode === "embedded"} onChange={() => { setSubtitleMode("embedded"); setRunError(null); }} className="mt-1 size-4 accent-current" />
              <span>
                <span className="font-bold">Embedded track</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">Read the subtitle already inside the MKV or MP4 on this device.</span>
              </span>
            </label>
            <label className={`flex cursor-pointer items-start gap-3 rounded-xl border-2 p-3 text-sm ${subtitleMode === "upload" ? "border-ink bg-sticker-cyan/25" : "border-ink/20 bg-muted/30"}`}>
              <input type="radio" name="phone-subtitle-source" value="upload" checked={subtitleMode === "upload"} onChange={() => { setSubtitleMode("upload"); setRunError(null); }} className="mt-1 size-4 accent-current" />
              <span>
                <span className="font-bold">SRT file</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">Use an external subtitle, or when the embedded track is image-based.</span>
              </span>
            </label>
          </fieldset>

          {film && filmStatus === "ready" && <div className="space-y-2 rounded-xl border-2 border-ink/20 bg-muted/40 p-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold">Extract all SRT tracks</p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                  Save every text subtitle track as its own .srt in one ZIP. The browser streams the MKV once
                  locally; Termux (<code className="font-mono">node termux-video-import.mjs srt "film.mkv"</code>)
                  is a native alternative for extracting ahead of time.
                </p>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void extractAllFilmSubtitles()}
                disabled={extractAllStatus === "extracting"}
              >
                {extractAllStatus === "extracting"
                  ? <LoaderCircle className="animate-spin" strokeWidth={2.25} aria-hidden="true" />
                  : <Download strokeWidth={2.25} aria-hidden="true" />}
                {extractAllStatus === "extracting" ? "Extracting SRTs…" : "Extract all SRTs"}
              </Button>
            </div>
            {extractAllStatus === "extracting" && <EngineProgress
              progress={extractAllProgress?.progress ?? null}
              label={extractAllProgress?.phase === "extracting"
                ? `Extracting SRT ${extractAllProgress.completed + 1} of ${extractAllProgress.total} · ${extractAllProgress.track.language ?? "unknown"}`
                : "Reading the subtitle tracks…"}
            />}
            {extractAllStatus === "error" && extractAllError && <Alert>{extractAllError}</Alert>}
            {extractAllStatus === "ready" && extractAllResult && <>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => downloadBlob(
                    new Blob([buildSubtitleZip(extractAllResult.files)], { type: "application/zip" }),
                    subtitleZipName(film.name),
                  )}
                >
                  <Download strokeWidth={2.25} aria-hidden="true" /> Download ZIP
                </Button>
                <span className="text-xs text-muted-foreground">
                  {extractAllResult.files.length} SRT file{extractAllResult.files.length === 1 ? "" : "s"} · ZIP downloaded automatically
                </span>
              </div>
              <ul className="space-y-1">
                {extractAllResult.files.map((file) => <li key={file.filename} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-ink/15 bg-card px-2.5 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold">{file.filename}</p>
                    <p className="text-[0.6875rem] text-muted-foreground">
                      {trackLabel(file.track)} · {cueCountLabel(file.summary.cueCount)}
                      {file.summary.firstStartMs !== null && file.summary.lastStartMs !== null
                        ? ` · ${formatSubtitleTime(file.summary.firstStartMs)}–${formatSubtitleTime(file.summary.lastStartMs)}`
                        : ""}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => downloadBlob(
                      new Blob([file.text], { type: "application/x-subrip;charset=utf-8" }),
                      file.filename,
                    )}
                  >
                    Download
                  </Button>
                </li>)}
              </ul>
              {extractAllResult.skipped.length > 0 && <ul className="space-y-1 text-[0.6875rem] text-muted-foreground">
                {extractAllResult.skipped.map((item) => <li key={item.track.index}>
                  Skipped {trackLabel(item.track)}: {item.message}
                </li>)}
              </ul>}
            </>}
          </div>}

          {subtitleMode === "embedded" && <>
            {matroskaFilm && !subtitleEngineDownloading
              ? <div className="rounded-xl border-2 border-ink/20 bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground">
                <Download strokeWidth={2.25} className="mr-1 inline" />
                Text subtitles inside this MKV or WebM are read directly from this device. Video and audio are skipped, so it usually takes seconds. An external SRT skips even that.
              </div>
              : <div className="rounded-xl border-2 border-ink/20 bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground">
                <Download strokeWidth={2.25} className="mr-1 inline" />
                {subtitleEngineDownloading
                  ? "The subtitle engine is downloading about 31 MB once. Your browser caches it for later imports."
                  : "The embedded-subtitle engine downloads about 31 MB once. External SRT skips the download and the wait."}
              </div>}

            {tracksStatus === "idle" && <Button type="button" variant="secondary" onClick={() => void readEmbeddedTracks()} disabled={!film || filmStatus !== "ready"}>
              <Download strokeWidth={2.25} /> Read embedded tracks
            </Button>}

            {tracksStatus === "loading" && <EngineProgress progress={tracksProgress} label="Reading the subtitle tracks…" />}
            {tracksStatus === "error" && <div className="space-y-2">
              <Alert>{tracksError}</Alert>
              <Button type="button" variant="secondary" size="sm" onClick={() => void readEmbeddedTracks()}>Try again</Button>
            </div>}

            {tracksStatus === "ready" && <>
              {tracks.length === 0
                ? <Alert><CircleExclamationPoint strokeWidth={2.25} className="mr-2 inline" /> This file has no subtitle track. Choose an SRT file instead.</Alert>
                : <div className="space-y-2">
                  <HelpLabel htmlFor="phone-subtitle-track" label="embedded subtitle track" help="Text tracks from the file. English or the default full track is picked first. Forced and partial tracks are skipped automatically; image-based tracks such as PGS need an external SRT.">
                    Embedded track
                  </HelpLabel>
                  <Select value={trackIndex === null ? "" : String(trackIndex)} onValueChange={changeTrack}>
                    <SelectTrigger id="phone-subtitle-track">
                      <SelectValue placeholder="Choose a subtitle track">{selectedTrackText ?? undefined}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {tracks.map((track) => <SelectItem key={track.index} value={String(track.index)} disabled={!track.textBased}>
                        {trackOptionLabel(track, trackCueCounts[track.index])}
                      </SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>}

              {!tracks.some((track) => track.textBased) && tracks.length > 0 && <Alert>
                <CircleExclamationPoint strokeWidth={2.25} className="mr-2 inline" /> Every subtitle track here is image-based (for example PGS or VobSub). Choose an SRT file instead.
              </Alert>}
              {forcedTrackSelected && <Alert>
                <CircleExclamationPoint strokeWidth={2.25} className="mr-2 inline" /> This track looks forced or partial. It usually covers only signs and foreign dialogue. Pick a fuller track or use an SRT file.
              </Alert>}

              {embeddedStatus === "reading" && <EngineProgress key={trackIndex ?? "none"} progress={embeddedProgress} label="Reading the selected subtitle track…" />}
              {embeddedStatus === "error" && <Alert>{embeddedError}</Alert>}
              {embeddedStatus === "ready" && embeddedSubtitle && <SubtitleSummaryCard summary={embeddedSubtitle.summary} sparse={sparseSubtitle} />}
            </>}
          </>}

          {subtitleMode === "upload" && <div className="space-y-2">
            <HelpLabel htmlFor="phone-srt-file" label="srt file" help="A UTF-8 SubRip file, up to 10 MB. Its timestamps are matched against the film on this device. The server parses it again as the final check.">
              SRT file
            </HelpLabel>
            <Input
              id="phone-srt-file"
              type="file"
              accept=".srt,application/x-subrip,text/plain"
              className="h-auto py-2 file:mr-3 file:rounded-lg file:border-0 file:bg-secondary file:px-3 file:py-1 file:font-heading file:text-sm file:font-bold"
              onChange={(event) => {
                void chooseSrt(event.target.files?.[0] ?? null);
                event.target.value = "";
              }}
            />
            {srtStatus === "reading" && <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">Reading the SRT…</p>}
            {srtStatus === "error" && <Alert>{srtError}</Alert>}
            {srtStatus === "ready" && srtSummary && <SubtitleSummaryCard summary={srtSummary} sparse={sparseSubtitle} />}
          </div>}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <HelpLabel htmlFor="phone-offset" label="sync offset" help="Shift every cue by this many milliseconds. Positive delays the subtitle; negative moves it earlier.">
                Sync offset (ms)
              </HelpLabel>
              <Input id="phone-offset" type="number" inputMode="numeric" value={offsetMs} onChange={(event) => setOffsetMs(event.target.value)} />
            </div>
            <div className="space-y-2">
              <HelpLabel htmlFor="phone-source-title" label="source title" help="Stored on every frame. Defaults to the filename with punctuation cleaned up.">
                Source title
              </HelpLabel>
              <Input id="phone-source-title" value={sourceTitle} onChange={(event) => setSourceTitle(event.target.value)} placeholder="La Boum" />
            </div>
          </div>

          {!captureSessionId && <div className="space-y-2">
            <HelpLabel htmlFor="phone-session" label="session" help="Optional. Leave as No Session to send these frames to the ungrouped Inbox. Choosing a Session keeps the whole film together there.">
              Session (optional)
            </HelpLabel>
            <SessionCombobox id="phone-session" label="Session (optional)" value={sessionId} onChange={setSessionId} />
          </div>}

          <label htmlFor="phone-hardsub" className="flex items-start gap-3 rounded-xl border-2 border-ink/20 bg-muted/30 p-3 text-sm">
            <input id="phone-hardsub" type="checkbox" checked={alreadyHardsubbed} onChange={(event) => setAlreadyHardsubbed(event.target.checked)} className="mt-1 size-4 accent-current" />
            <span>
              <span className="font-bold">The film already has subtitles burned in (hardsub)</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">Skip drawing the subtitle again on the uploaded frames. A text track or SRT is still needed for cue timings.</span>
            </span>
          </label>

          <p className="text-xs leading-relaxed text-muted-foreground">
            Open the film once in a player if the browser cannot read it. The Termux importer remains available for unsupported codecs and image subtitles.
          </p>
        </SheetBody>
        <SheetFooter>
          <div className="flex flex-col gap-3">
            {runError && <Alert>{runError}</Alert>}
            <div className="flex justify-end gap-3">
              <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
              <Button type="button" onClick={startImport} disabled={!canStart}>
                {filmStatus === "opening" || filmStatus === "checking"
                  ? "Checking the film…"
                  : subtitleBusy
                    ? "Reading subtitles…"
                    : "Start import"}
              </Button>
            </div>
          </div>
        </SheetFooter>
      </>}

      {stage !== "setup" && <>
        <SheetBody className="grid content-start gap-5">
          <section className="rounded-2xl border-2 border-ink bg-card p-4 shadow-hard-sm">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate font-semibold" title={film?.name}>{film?.name ?? "Film"}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {progress ? phaseCopy(progress) : "Preparing…"}
                </p>
              </div>
              <Badge variant={runResult?.status === "completed" && runResult.failedCues === 0 ? "secondary" : "default"}>
                {runResult?.status === "completed" && runResult.failedCues === 0 ? "Completed" : active ? "Running" : "Paused"}
              </Badge>
            </div>

            <div className="mt-4 h-2 overflow-hidden rounded-full border border-ink bg-input" role="progressbar" aria-valuemin={0} aria-valuemax={Math.max(1, progress?.total ?? 1)} aria-valuenow={progress?.processed ?? 0} aria-label="Phone import progress">
              <div className="h-full bg-sticker-lime transition-[width]" style={{ width: `${progressPercent}%` }} />
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[0.6875rem] uppercase tracking-wider text-muted-foreground">
              <span>{progress ? `${progress.processed} / ${progress.total || "?"} frames` : "0 frames"}</span>
              {(progress?.failed ?? 0) > 0 && <span className="text-destructive">{progress?.failed} failed</span>}
              <span>{progressPercent}%</span>
            </div>

            {active && <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
              Keep this screen open. Chrome can pause tabs in the background; if the tab closes, reopen this dialog and continue with the same film.
            </p>}

            {active && <div className="mt-4 flex flex-col gap-3">
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <input type="checkbox" checked={removeFrames} onChange={(event) => setRemoveFrames(event.target.checked)} className="size-4 accent-current" />
                Also remove frames created so far if I cancel
              </label>
              <Button type="button" variant="secondary" onClick={() => void cancelRun()} disabled={stopping}>
                {stopping ? "Stopping…" : "Cancel import"}
              </Button>
            </div>}
          </section>

          {runError && <Alert>
            <CircleExclamationPoint strokeWidth={2.25} className="mr-2 inline" />
            {runError}
          </Alert>}

          {!active && runResult && <section className="rounded-2xl border-2 border-ink bg-card p-4">
            <div className="flex items-center gap-2">
              <CircleCheck strokeWidth={2.25} className="text-sticker-lime" />
              <h2 className="font-heading text-sm font-bold">
                {runResult.failedCues > 0 ? "Import finished with failed cues" : "Import complete"}
              </h2>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              {createdFrames} frame{createdFrames === 1 ? "" : "s"} added to {destinationName}
              {runResult.failedCues > 0 ? `, ${runResult.failedCues} cue${runResult.failedCues === 1 ? "" : "s"} failed` : ""}.
              {" "}The existing import panel on the page shows the result while you review.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button asChild variant="secondary" size="sm"><Link to={destinationPath} onClick={onClose}>
                <ExternalLink strokeWidth={2.25} /> Open {destination ? "Session" : "Inbox"}
              </Link></Button>
              {runResult.failedCues > 0 && <Button type="button" size="sm" onClick={continueImport}>
                Retry failed cues
              </Button>}
            </div>
          </section>}

          {!active && !runResult && runError && <div className="flex flex-wrap gap-2">
            {progressRef.current?.import && <Button type="button" onClick={continueImport}>Continue import</Button>}
            <Button type="button" variant="secondary" onClick={() => { setStage("setup"); setRunError(null); }}>Back to setup</Button>
          </div>}
        </SheetBody>
        <SheetFooter>
          <div className="flex justify-end gap-3">
            {!active && <Button type="button" variant="secondary" onClick={onClose}>Done</Button>}
          </div>
        </SheetFooter>
      </>}
  </>;
}

function FileCard({ film, meta, status, error, tooLarge, onRetry }: {
  film: File;
  meta: FilmMeta | null;
  status: FilmStatus;
  error: string | null;
  tooLarge: boolean;
  onRetry: () => void;
}) {
  return <div className="rounded-xl border-2 border-ink/20 bg-muted/40 p-3">
    <div className="flex flex-wrap items-center gap-2">
      <Badge variant="secondary">Stays on this device</Badge>
      <Badge variant="outline">{formatSize(film.size)}</Badge>
      {meta && <Badge variant="outline">{meta.width} × {meta.height}</Badge>}
      {meta && <Badge variant="outline">{formatDuration(meta.durationMs)}</Badge>}
    </div>
    <p className="mt-2 break-words text-xs text-muted-foreground">{film.name}</p>
    {status === "opening" && <p className="mt-2 font-mono text-xs uppercase tracking-wider text-muted-foreground">Reading the file…</p>}
    {status === "checking" && <p className="mt-2 font-mono text-xs uppercase tracking-wider text-muted-foreground">Checking that this device can decode it…</p>}
    {status === "ready" && <p className="mt-2 flex items-center gap-1 text-xs font-semibold text-muted-foreground"><CircleCheck strokeWidth={2.25} /> This device can decode the film.</p>}
    {status === "error" && error && <Alert className="mt-3">
      {error}
      {!tooLarge && <Button type="button" variant="secondary" size="sm" className="mt-3" onClick={onRetry}>Check again</Button>}
    </Alert>}
  </div>;
}

function SubtitleSummaryCard({ summary, sparse }: { summary: SubtitleSummary; sparse: boolean }) {
  return <div className="space-y-2">
    <div className="flex flex-wrap items-center gap-2">
      <Badge variant="outline">{cueCountLabel(summary.cueCount)}</Badge>
      {summary.firstStartMs !== null && <Badge variant="outline">{formatSubtitleTime(summary.firstStartMs)}</Badge>}
      {summary.lastStartMs !== null && <Badge variant="outline">{formatSubtitleTime(summary.lastStartMs)}</Badge>}
    </div>
    {sparse && <Alert>
      <CircleExclamationPoint strokeWidth={2.25} className="mr-2 inline" />
      This subtitle looks partial: only {cueCountLabel(summary.cueCount)} were found. Check that it is the full track, not a forced or signs-only subtitle.
    </Alert>}
  </div>;
}

function EngineProgress({ progress, label }: {
  progress: SubtitleEngineProgress | null;
  label: string;
}) {
  const [startedAt] = useState(() => Date.now());
  const elapsedMs = useElapsedMs(startedAt);
  const percent = enginePercent(progress);
  // At 1-2% the linear estimate is wildly inflated by the initial startup
  // cost. Wait for a meaningful amount of work before showing a countdown.
  const remainingMs = progress?.phase === "extracting" && percent !== null && percent >= 10 && percent < 100
    ? Math.max(0, Math.round((elapsedMs * (100 - percent)) / percent))
    : null;

  return <div className="rounded-xl border-2 border-ink/20 bg-muted/40 p-3">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <p role="status" aria-live="polite" className="flex items-center gap-2 font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-foreground">
        {percent === null && <LoaderCircle className="animate-spin" size={13} strokeWidth={2.25} aria-hidden="true" />}
        {label}
      </p>
      <span className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-muted-foreground" aria-hidden="true">
        {formatElapsed(elapsedMs)}
      </span>
    </div>
    {percent !== null && <div className="mt-2 h-2 overflow-hidden rounded-full border border-ink bg-input" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label={progress?.phase === "downloading" ? "Subtitle engine download" : "Subtitle reading progress"}>
      <div className="h-full bg-sticker-cyan transition-[width]" style={{ width: `${percent}%` }} />
    </div>}
    <p className="mt-2 text-xs text-muted-foreground">
      {progress ? engineProgressDetail(progress) : "Preparing the subtitle reader…"}
      {remainingMs !== null && remainingMs >= 1_000 ? ` About ${formatElapsed(remainingMs)} left.` : ""}
    </p>
  </div>;
}

function useElapsedMs(startedAt: number): number {
  const [now, setNow] = useState(startedAt);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);
  return Math.max(0, now - startedAt);
}

function isMatroskaFile(file: File): boolean {
  return /\.(mkv|webm|mka)$/i.test(file.name);
}

function enginePercent(progress: SubtitleEngineProgress | null): number | null {
  if (progress?.phase === "downloading" && progress.totalBytes) {
    return Math.min(100, Math.round((progress.loadedBytes / progress.totalBytes) * 100));
  }
  if (progress?.phase === "extracting" && progress.ratio !== null) {
    return Math.min(100, Math.round(progress.ratio * 100));
  }
  return null;
}

function engineProgressDetail(progress: SubtitleEngineProgress): string {
  switch (progress.phase) {
    case "downloading":
      return (progress.totalBytes
        ? `${formatSize(progress.loadedBytes)} of ${formatSize(progress.totalBytes)}`
        : `${formatSize(progress.loadedBytes)} downloaded`)
        + " · downloaded once and cached by the browser";
    case "probing":
      return "Inspecting the film for subtitle tracks…";
    case "extracting":
      return "Reading subtitle cues from the film on this device."
        + (progress.cueCount !== null && progress.cueCount > 0
          ? ` ${cueCountLabel(progress.cueCount)} found so far.`
          : "");
  }
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.display = "none";
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

async function planPendingRemoteCaptures(
  importId: string,
  signal: AbortSignal,
): Promise<PlannedFrameCapture[]> {
  const captures: PlannedFrameCapture[] = [];
  let afterPosition = -1;
  for (;;) {
    const page = await listRemoteCues(
      importId,
      { status: "pending", afterPosition, limit: 100 },
      signal,
    );
    for (const cue of page.cues) {
      captures.push({ sampleTimeMs: cue.sampleTimeMs, endMs: cue.endMs });
    }
    const last = page.cues[page.cues.length - 1];
    if (!last || page.nextPosition === null || last.position <= afterPosition) break;
    afterPosition = last.position;
    if (captures.length >= 10_000) break;
  }
  return captures;
}

function cueCountLabel(count: number): string {
  return `${count} cue${count === 1 ? "" : "s"}`;
}

function trackOptionLabel(track: VideoSubtitleTrack, cueCount: number | undefined): string {
  const label = trackLabel(track);
  return cueCount === undefined ? label : `${label} · ${cueCountLabel(cueCount)}`;
}

function isResumable(record: VideoImport): boolean {
  if (record.status === "queued" || record.status === "preparing" || record.status === "processing") return true;
  return (record.status === "completed" || record.status === "failed") && record.failedCues > 0;
}

function phaseCopy(progress: PhoneImportProgress): string {
  switch (progress.phase) {
    case "creating":
      return "Creating the import…";
    case "starting":
      return "Starting the import…";
    case "preparing":
      return "Preparing frames on this device…";
    case "processing":
      return `Sending frames from this device · ${progress.processed} of ${progress.total || "?"}`;
    case "retrying":
      return "Queuing the failed cues again…";
    case "completing":
      return "Settling the import…";
    case "completed":
      return "Finished.";
  }
}

function defaultTitle(filename: string): string {
  return filename
    .replace(/\.[^.]+$/, "")
    .replace(/[._]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseOffset(value: string): number {
  const parsed = Number.parseInt(value || "0", 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatDuration(milliseconds: number): string {
  const totalSeconds = Math.max(0, Math.round(milliseconds / 1_000));
  const hours = Math.floor(totalSeconds / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
}

function formatElapsed(milliseconds: number): string {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1_000));
  const hours = Math.floor(totalSeconds / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
    : `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function staleOperation(): DOMException {
  return new DOMException("A newer file was chosen.", "AbortError");
}

function isStaleOperation(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}
