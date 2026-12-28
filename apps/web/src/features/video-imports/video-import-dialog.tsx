import { Smartphone, Film, Captions, CircleExclamationPoint, FileText, SquarePlay } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { HelpLabel } from "@/components/ui/field-help";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetBody, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { PdfImportPanel, type PdfImportPanelHandle } from "@/features/captures/pdf-import-panel";
import { SessionCombobox } from "@/features/sessions/session-combobox";
import { SrtImportPanel } from "@/features/subtitle-imports/srt-import-panel";
import type { VideoProbe, YouTubeCaptionTrack, YouTubeInspection } from "@/types/api";
import { isImeConfirmingEnter } from "@/lib/ime";
import { formatSubtitleTime } from "@/lib/utils";
import { PhoneImportPanel, type PhoneImportPanelHandle } from "./phone/phone-import-panel";
import { createVideoImport, createYouTubeImport, inspectVideo, inspectYouTube, listVideoFiles } from "./video-import-api";
import { isForcedLike, trackLabel, trackPreferenceScore } from "./subtitle-preference";

const MAX_WIDTH = 1_920;
const MAX_HEIGHT = 1_080;

type SourceMode = "file" | "youtube" | "phone" | "srt" | "pdf";

export function VideoImportDialog({ captureSessionId }: { captureSessionId?: string }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<SourceMode>("file");
  const [filename, setFilename] = useState("");
  const [subtitleSource, setSubtitleSource] = useState<"embedded" | "upload">("embedded");
  const [trackIndex, setTrackIndex] = useState<number | null>(null);
  const [offsetMs, setOffsetMs] = useState("0");
  const [burnSubtitle, setBurnSubtitle] = useState(true);
  const [sourceTitle, setSourceTitle] = useState("");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [createSession, setCreateSession] = useState(false);
  const [srt, setSrt] = useState<File | null>(null);
  const [youtubeInput, setYoutubeInput] = useState("");
  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [youtubeTrack, setYoutubeTrack] = useState<{ origin: "manual" | "auto"; language: string } | null>(null);
  const [youtubeHeight, setYoutubeHeight] = useState<480 | 720>(480);
  const [captureFrames, setCaptureFrames] = useState(true);
  const [confirmPhoneClose, setConfirmPhoneClose] = useState(false);
  const phonePanelRef = useRef<PhoneImportPanelHandle>(null);
  const pdfPanelRef = useRef<PdfImportPanelHandle>(null);
  const queryClient = useQueryClient();

  const files = useQuery({
    queryKey: ["video-files"],
    queryFn: listVideoFiles,
    enabled: open && mode === "file",
    staleTime: 10_000,
  });
  const video = useQuery({
    queryKey: ["video-probe", filename],
    queryFn: () => inspectVideo(filename),
    enabled: open && mode === "file" && Boolean(filename),
    staleTime: 60_000,
  });
  const youtube = useQuery({
    queryKey: ["youtube-inspect", youtubeUrl, youtubeTrack?.origin ?? null, youtubeTrack?.language ?? null],
    queryFn: () => inspectYouTube(youtubeUrl, youtubeTrack),
    enabled: open && mode === "youtube" && Boolean(youtubeUrl),
    staleTime: 60_000,
    retry: false,
  });
  const probe: VideoProbe | null = video.data?.video ?? null;
  const inspection: YouTubeInspection | null = youtube.data?.youtube ?? null;
  const selectedFile = files.data?.files.find((file) => file.filename === filename) ?? null;
  const hdr = probe?.isHdr ?? false;
  const tooLarge = probe ? probe.width > MAX_WIDTH || probe.height > MAX_HEIGHT : false;
  const blocked = hdr || tooLarge || selectedFile?.inUse === true;
  const textTracks = probe?.subtitleTracks.filter((track) => track.textBased) ?? [];
  const fullTextTracks = textTracks.filter((track) => !isForcedLike(track));
  const selectedTrack = textTracks.find((track) => track.index === trackIndex) ?? null;
  const forcedTrackSelected = selectedTrack !== null && isForcedLike(selectedTrack);
  const selectedYouTubeTrack = inspection
    ? findYouTubeTrack(inspection, youtubeTrack) ?? inspection.selectedTrack
    : null;

  useEffect(() => {
    if (inspection && inspection.maxHeight < 720) setYoutubeHeight(480);
  }, [inspection]);

  useEffect(() => {
    if (!probe) return;
    const preferred = probe.subtitleTracks
      .filter((track) => track.textBased && !isForcedLike(track))
      .sort((left, right) => {
        const score = trackPreferenceScore(right) - trackPreferenceScore(left);
        return score !== 0 ? score : left.index - right.index;
      })[0];
    setTrackIndex(preferred?.index ?? null);
  }, [probe]);

  const mutation = useMutation({
    mutationFn: () => mode === "youtube"
      ? createYouTubeImport({
          url: youtubeUrl,
          captureSessionId: captureSessionId ?? sessionId,
          createSession: !captureSessionId && !sessionId && createSession,
          language: selectedYouTubeTrack?.language ?? null,
          origin: selectedYouTubeTrack?.origin ?? null,
          videoHeight: youtubeHeight,
          captureFrames,
        })
      : createVideoImport({
          filename,
          captureSessionId: captureSessionId ?? sessionId,
          sourceTitle,
          subtitleSource,
          trackIndex: subtitleSource === "embedded" ? trackIndex : null,
          offsetMs: Number.parseInt(offsetMs || "0", 10) || 0,
          burnSubtitle,
          srt: subtitleSource === "upload" ? srt : null,
        }),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ["video-imports"] });
      await queryClient.invalidateQueries({ queryKey: ["video-files"] });
      setOpen(false);
      if (mode === "youtube") {
        toast.success(
          result.import.totalCues > 0
            ? captureFrames
              ? `${result.import.totalCues} caption cues queued. Use Run now to start, or wait for the nightly worker.`
              : `${result.import.totalCues} timestamped moments queued. Generate stills later from any moment.`
            : "YouTube video queued. Use Run now to start, or wait for the nightly worker.",
        );
        return;
      }
      toast.success(
        result.import.totalCues > 0
          ? `${result.import.totalCues} cues queued. Use Run now to start, or wait for the nightly worker.`
          : "Frames queued. Use Run now to start, or wait for the nightly worker.",
      );
    },
  });

  const reset = () => {
    mutation.reset();
    setMode("file");
    setFilename("");
    setSubtitleSource("embedded");
    setTrackIndex(null);
    setOffsetMs("0");
    setBurnSubtitle(true);
    setSourceTitle("");
    setSessionId(null);
    setCreateSession(false);
    setSrt(null);
    setYoutubeInput("");
    setYoutubeUrl("");
    setYoutubeTrack(null);
    setYoutubeHeight(480);
    setCaptureFrames(true);
    setConfirmPhoneClose(false);
  };

  const closeSheet = () => {
    setOpen(false);
    reset();
  };

  const onOpenChange = (next: boolean) => {
    if (!next && mode === "phone" && phonePanelRef.current?.isActive()) {
      setConfirmPhoneClose(true);
      return;
    }
    // A PDF import is uploading page by page; leaving now would keep sending
    // pages after the UI is gone, so the sheet stays open until it finishes.
    if (!next && mode === "pdf" && pdfPanelRef.current?.isActive()) return;
    setOpen(next);
    if (!next) reset();
  };

  const stopPhoneImport = () => {
    setConfirmPhoneClose(false);
    void phonePanelRef.current?.cancelImport();
    closeSheet();
  };

  const chooseFile = (next: string) => {
    setFilename(next);
    setTrackIndex(null);
    setSrt(null);
    setSourceTitle(next.replace(/\.[^.]+$/, "").replace(/[._]+/g, " ").replace(/\s+/g, " ").trim());
    mutation.reset();
  };

  const checkYouTube = () => {
    const value = youtubeInput.trim();
    if (!value) return;
    setYoutubeTrack(null);
    setYoutubeHeight(480);
    setYoutubeUrl(value);
    mutation.reset();
  };

  // Editing the link after a check leaves the old inspection behind otherwise,
  // so the preview and the queued URL could describe different videos.
  const changeYouTubeInput = (value: string) => {
    setYoutubeInput(value);
    if (youtubeUrl && value.trim() !== youtubeUrl) {
      setYoutubeUrl("");
      setYoutubeTrack(null);
      setYoutubeHeight(480);
      mutation.reset();
    }
  };

  const canSubmit = mode === "youtube"
    ? Boolean(youtubeUrl)
      && youtubeInput.trim() === youtubeUrl
      && Boolean(inspection)
      && !youtube.isPending
      && !mutation.isPending
    : Boolean(filename) &&
      !blocked &&
      (subtitleSource === "embedded" ? trackIndex !== null : Boolean(srt)) &&
      !mutation.isPending;

  const sourcePicker = <fieldset className="grid gap-2">
    <legend className="mb-1 text-sm font-bold">What are you importing?</legend>
    <div className="grid gap-2 sm:grid-cols-2">
      <label className="flex cursor-pointer items-start gap-3 rounded-xl border-2 border-ink/20 bg-muted/30 p-3 text-sm">
        <input type="radio" name="import-source" value="file" checked={mode === "file"} onChange={() => { setMode("file"); mutation.reset(); }} className="mt-1 size-4 accent-current" />
        <span><span className="flex items-center gap-1.5 font-bold"><Film strokeWidth={2.25} /> Server file</span><span className="mt-0.5 block text-xs text-muted-foreground">A film already in the drop folder.</span></span>
      </label>
      <label className="flex cursor-pointer items-start gap-3 rounded-xl border-2 border-ink/20 bg-muted/30 p-3 text-sm">
        <input type="radio" name="import-source" value="youtube" checked={mode === "youtube"} onChange={() => { setMode("youtube"); mutation.reset(); }} className="mt-1 size-4 accent-current" />
        <span><span className="flex items-center gap-1.5 font-bold"><SquarePlay strokeWidth={2.25} /> YouTube URL</span><span className="mt-0.5 block text-xs text-muted-foreground">Downloaded by the server, then deleted.</span></span>
      </label>
      <label className="flex cursor-pointer items-start gap-3 rounded-xl border-2 border-ink/20 bg-muted/30 p-3 text-sm">
        <input type="radio" name="import-source" value="phone" checked={mode === "phone"} onChange={() => { setMode("phone"); mutation.reset(); }} className="mt-1 size-4 accent-current" />
        <span><span className="flex items-center gap-1.5 font-bold"><Smartphone strokeWidth={2.25} /> From this device</span><span className="mt-0.5 block text-xs text-muted-foreground">Read here; only the frames are uploaded.</span></span>
      </label>
      <label className="flex cursor-pointer items-start gap-3 rounded-xl border-2 border-ink/20 bg-muted/30 p-3 text-sm">
        <input type="radio" name="import-source" value="srt" checked={mode === "srt"} onChange={() => { setMode("srt"); mutation.reset(); }} className="mt-1 size-4 accent-current" />
        <span><span className="flex items-center gap-1.5 font-bold"><Captions strokeWidth={2.25} /> SRT only</span><span className="mt-0.5 block text-xs text-muted-foreground">A subtitle file without a film. Text captures only.</span></span>
      </label>
      <label className="flex cursor-pointer items-start gap-3 rounded-xl border-2 border-ink/20 bg-muted/30 p-3 text-sm">
        <input type="radio" name="import-source" value="pdf" checked={mode === "pdf"} onChange={() => { setMode("pdf"); mutation.reset(); }} className="mt-1 size-4 accent-current" />
        <span><span className="flex items-center gap-1.5 font-bold"><FileText strokeWidth={2.25} /> PDF</span><span className="mt-0.5 block text-xs text-muted-foreground">Pages become image captures with selectable text.</span></span>
      </label>
    </div>
  </fieldset>;

  return <>
    <Sheet open={open} onOpenChange={onOpenChange}>
    <SheetTrigger asChild><Button variant="secondary" className="w-full sm:w-auto"><Film strokeWidth={2.25} /> Import</Button></SheetTrigger>
    <SheetContent className="sm:w-[min(720px,calc(100%-2rem))]">
      <SheetHeader>
        <SheetTitle>{mode === "phone" ? "Import from device" : mode === "srt" ? "Import subtitles" : mode === "pdf" ? "Import a PDF" : "Import a video"}</SheetTitle>
        <SheetDescription>
          {mode === "phone"
            ? "The film stays on this device. Only subtitle cues and WebP frames are uploaded."
            : mode === "srt"
              ? "Upload an SRT file. One subtitle cue becomes one text Capture, inserted in cue order by the background worker at about 30 cues per minute."
              : mode === "pdf"
                ? "Each selected page becomes one image capture with its page number and selectable text. The PDF itself is never stored. Pages without a text layer can still use “Extract from screenshot” afterwards."
                : "Each subtitle cue becomes one capture in your Inbox. YouTube imports can keep timestamps only and generate stills later."}
        </SheetDescription>
      </SheetHeader>
      {mode === "phone" ? (
        <PhoneImportPanel
          ref={phonePanelRef}
          captureSessionId={captureSessionId}
          onClose={closeSheet}
          sourcePicker={sourcePicker}
        />
      ) : mode === "srt" ? (
        <SrtImportPanel
          captureSessionId={captureSessionId}
          onClose={closeSheet}
          sourcePicker={sourcePicker}
        />
      ) : mode === "pdf" ? (
        <PdfImportPanel
          ref={pdfPanelRef}
          captureSessionId={captureSessionId}
          onClose={closeSheet}
          sourcePicker={sourcePicker}
        />
      ) : (
      <form noValidate className="flex min-h-0 flex-1 flex-col" onSubmit={(event) => { event.preventDefault(); mutation.mutate(); }}>
        <SheetBody className="grid content-start gap-5">
        {sourcePicker}

        {mode === "file" && <>
        <div className="space-y-2">
          <HelpLabel htmlFor="video-file" label="video file" help="Videos waiting in the server's drop folder. Upload the film over SFTP first, then pick it here.">Video file</HelpLabel>
          <Select value={filename} onValueChange={chooseFile} disabled={files.isPending || (files.data?.files.length ?? 0) === 0}>
            <SelectTrigger id="video-file" className="h-auto min-h-11 py-2">
              <SelectValue placeholder={files.isPending ? "Reading the inbox…" : "Choose a video"} />
            </SelectTrigger>
            <SelectContent>
              {(files.data?.files ?? []).map((file) => <SelectItem key={file.filename} value={file.filename} disabled={file.inUse}>
                {file.filename}{file.inUse ? " · import in progress" : ""}
              </SelectItem>)}
            </SelectContent>
          </Select>
          {files.isError && <Alert>{files.error.message}</Alert>}
          {!files.isPending && !files.isError && (files.data?.files.length ?? 0) === 0 && (
            <p className="text-sm text-muted-foreground">No videos in the drop folder yet. Upload one over SFTP, then reopen this dialog.</p>
          )}
          {selectedFile && <p className="text-xs text-muted-foreground">{formatSize(selectedFile.sizeBytes)} · added {formatDate(selectedFile.modifiedAt)}</p>}
        </div>

        {filename && <div className="rounded-xl border-2 border-ink/20 bg-muted/40 p-3">
          {video.isPending && <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">Reading the file…</p>}
          {video.isError && <Alert>{video.error.message}</Alert>}
          {probe && <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge variant="outline">{formatDuration(probe.durationMs)}</Badge>
            <Badge variant="outline">{probe.width} × {probe.height}</Badge>
            <Badge variant="outline">{probe.videoCodec}</Badge>
            <Badge variant={probe.isHdr ? "destructive" : "secondary"}>{probe.isHdr ? "HDR" : "SDR"}</Badge>
            {probe.hasAudio && <Badge variant="outline">Audio</Badge>}
          </div>}
        </div>}

        {hdr && <Alert><CircleExclamationPoint strokeWidth={2.25} className="mr-2 inline" /> HDR video is not supported yet. This file cannot be queued.</Alert>}
        {tooLarge && <Alert><CircleExclamationPoint strokeWidth={2.25} className="mr-2 inline" /> {probe?.width} × {probe?.height} exceeds the 1080p limit. This file cannot be queued.</Alert>}
        {selectedFile?.inUse && <Alert>This video already has an import in progress. Pick another file or wait for the worker.</Alert>}

        <fieldset className="grid gap-2" disabled={!probe || blocked}>
          <legend className="mb-1 text-sm font-bold">Subtitles</legend>
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border-2 border-ink/20 bg-muted/30 p-3 text-sm">
            <input type="radio" name="video-subtitle-source" value="embedded" checked={subtitleSource === "embedded"} onChange={() => setSubtitleSource("embedded")} className="mt-1 size-4 accent-current" />
            <span><span className="font-bold">Use embedded track</span><span className="mt-0.5 block text-xs text-muted-foreground">English is picked automatically when the file has it.</span></span>
          </label>
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border-2 border-ink/20 bg-muted/30 p-3 text-sm">
            <input type="radio" name="video-subtitle-source" value="upload" checked={subtitleSource === "upload"} onChange={() => setSubtitleSource("upload")} className="mt-1 size-4 accent-current" />
            <span><span className="font-bold">Upload SRT</span><span className="mt-0.5 block text-xs text-muted-foreground">Use this for hardsubbed or textless files, or when you already have a better subtitle.</span></span>
          </label>
        </fieldset>

        {probe && subtitleSource === "embedded" && <div className="space-y-2">
          <HelpLabel htmlFor="video-track" label="subtitle track" help="Text tracks from the file. Forced and partial tracks are skipped automatically; English or the default full track is picked first. Image-based tracks such as PGS need an SRT upload instead.">Embedded track</HelpLabel>
          <Select value={trackIndex === null ? "" : String(trackIndex)} onValueChange={(value) => setTrackIndex(Number(value))}>
            <SelectTrigger id="video-track"><SelectValue placeholder="No full text subtitle track" /></SelectTrigger>
            <SelectContent>
              {probe.subtitleTracks.map((track) => <SelectItem key={track.index} value={String(track.index)} disabled={!track.textBased}>
                {trackLabel(track)}
              </SelectItem>)}
            </SelectContent>
          </Select>
          {textTracks.length === 0 && <p className="text-sm text-muted-foreground">This file has no text subtitle track. Switch to Upload SRT.</p>}
          {textTracks.length > 0 && fullTextTracks.length === 0 && (
            <Alert><CircleExclamationPoint strokeWidth={2.25} className="mr-2 inline" /> This file only has forced or partial text tracks. Upload a full SRT instead.</Alert>
          )}
          {forcedTrackSelected && (
            <Alert><CircleExclamationPoint strokeWidth={2.25} className="mr-2 inline" /> This track looks forced or partial. It usually covers only signs and foreign dialogue. Pick a fuller track or upload a full SRT.</Alert>
          )}
        </div>}

        {subtitleSource === "upload" && <div className="space-y-2">
          <HelpLabel htmlFor="video-srt-file" label="srt file" help="A UTF-8 SubRip file, up to 10 MB. Its timestamps are used against the video.">SRT file</HelpLabel>
          <Input id="video-srt-file" type="file" accept=".srt,application/x-subrip,text/plain" className="h-auto py-2 file:mr-3 file:rounded-lg file:border-0 file:bg-secondary file:px-3 file:py-1 file:font-heading file:text-sm file:font-bold" onChange={(event) => setSrt(event.target.files?.[0] ?? null)} />
          {srt && <p className="text-xs text-muted-foreground">{srt.name} · {(srt.size / 1024).toFixed(srt.size < 1024 * 1024 ? 0 : 1)} KB</p>}
        </div>}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <HelpLabel htmlFor="video-offset" label="sync offset" help="Shift every cue by this many milliseconds. Positive delays the subtitle; negative moves it earlier.">Sync offset (ms)</HelpLabel>
            <Input id="video-offset" type="number" inputMode="numeric" value={offsetMs} onChange={(event) => setOffsetMs(event.target.value)} />
          </div>
          <div className="space-y-2">
            <HelpLabel htmlFor="video-source-title" label="source title" help="Stored on every frame. Defaults to the filename with punctuation cleaned up.">Source title</HelpLabel>
            <Input id="video-source-title" value={sourceTitle} onChange={(event) => setSourceTitle(event.target.value)} placeholder="La Boum" />
          </div>
        </div>

        <label htmlFor="video-hardsub" className="flex items-start gap-3 rounded-xl border-2 border-ink/20 bg-muted/30 p-3 text-sm">
          <input id="video-hardsub" type="checkbox" checked={!burnSubtitle} onChange={(event) => setBurnSubtitle(!event.target.checked)} className="mt-1 size-4 accent-current" />
          <span><span className="font-bold">The video already has subtitles burned in (hardsub)</span><span className="mt-0.5 block text-xs text-muted-foreground">Skip drawing the subtitle again. A text track or SRT is still needed for cue timings.</span></span>
        </label>
        </>}

        {mode === "youtube" && <>
          <div className="space-y-2">
            <HelpLabel htmlFor="youtube-url" label="youtube url" help="A single YouTube video link. Playlists, live streams, and private videos are rejected. English captions are required.">YouTube URL</HelpLabel>
            <div className="flex gap-2">
              <Input
                id="youtube-url"
                value={youtubeInput}
                onChange={(event) => changeYouTubeInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" || isImeConfirmingEnter(event)) return;
                  event.preventDefault();
                  checkYouTube();
                }}
                placeholder="https://www.youtube.com/watch?v=…"
                autoComplete="off"
              />
              <Button type="button" variant="secondary" disabled={!youtubeInput.trim() || youtube.isFetching} onClick={checkYouTube}>
                {youtube.isFetching ? "Checking…" : "Check video"}
              </Button>
            </div>
          </div>

          {youtube.isError && <Alert>
            <CircleExclamationPoint strokeWidth={2.25} className="mr-2 inline" />
            {youtube.error.message}
            {isYouTubeCookieError(youtube.error) && <Link to="/settings?tab=general" className="mt-2 block font-bold underline underline-offset-4">Open Settings → General to upload fresh YouTube cookies</Link>}
          </Alert>}
          {youtube.isFetching && !inspection && <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">Reading video and captions…</p>}

          {inspection && <div className="space-y-3 rounded-xl border-2 border-ink/20 bg-muted/40 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">{formatDuration(inspection.video.durationMs)}</Badge>
              <Badge variant="secondary">{inspection.maxHeight >= 720 ? "480p / 720p" : "480p"}</Badge>
              <Badge variant={selectedYouTubeTrack?.origin === "auto" ? "destructive" : "outline"}>
                {selectedYouTubeTrack?.origin === "auto" ? "Auto-generated captions" : "Creator captions"}
              </Badge>
            </div>
            <div><p className="font-semibold leading-snug">{inspection.video.title}</p><p className="text-xs text-muted-foreground">{inspection.video.channel ?? "Unknown channel"} · {inspection.cueCount.toLocaleString("en-US")} usable cues</p></div>
            {inspection.video.playableInEmbed === false && <Alert>
              <CircleExclamationPoint strokeWidth={2.25} className="mr-2 inline" />
              Embedding is disabled for this video. Captions and still frames import normally, but moments open on YouTube instead of playing inside the app.
            </Alert>}
            <div className="space-y-2">
              <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">Caption track</p>
              {inspection.tracks.map((track) => <label key={`${track.origin}:${track.language}`} className="flex cursor-pointer items-start gap-3 rounded-xl border-2 border-ink/15 bg-card p-3 text-sm">
                <input
                  type="radio"
                  name="youtube-track"
                  checked={selectedYouTubeTrack?.origin === track.origin && selectedYouTubeTrack.language === track.language}
                  onChange={() => setYoutubeTrack({ origin: track.origin, language: track.language })}
                  className="mt-1 size-4 accent-current"
                />
                <span>
                  <span className="font-bold">{track.origin === "manual" ? "Creator captions" : "Auto-generated captions"} · {youtubeTrackLanguage(track.language)}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {track.origin === "manual"
                      ? "Written or reviewed by the channel owner."
                      : "Recognised by YouTube. Words and punctuation can be wrong."}
                    {track.name ? ` · ${track.name}` : ""}
                  </span>
                </span>
              </label>)}
            </div>
            <div className="space-y-2">
              <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">Video quality</p>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="flex cursor-pointer items-start gap-3 rounded-xl border-2 border-ink/15 bg-card p-3 text-sm">
                  <input
                    type="radio"
                    name="youtube-height"
                    checked={youtubeHeight === 480}
                    onChange={() => setYoutubeHeight(480)}
                    className="mt-1 size-4 accent-current"
                  />
                  <span>
                    <span className="font-bold">480p</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">Smaller stills and less storage. Default.</span>
                  </span>
                </label>
                <label className={`flex items-start gap-3 rounded-xl border-2 border-ink/15 bg-card p-3 text-sm ${inspection.maxHeight < 720 ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}>
                  <input
                    type="radio"
                    name="youtube-height"
                    checked={youtubeHeight === 720}
                    onChange={() => setYoutubeHeight(720)}
                    disabled={inspection.maxHeight < 720}
                    className="mt-1 size-4 accent-current"
                  />
                  <span>
                    <span className="font-bold">720p</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      {inspection.maxHeight < 720 ? "This server caps downloads at 480p." : "Sharper stills, roughly twice the storage."}
                    </span>
                  </span>
                </label>
              </div>
              <p className="text-xs text-muted-foreground">Captions always come from subtitles; quality only affects the still image. If YouTube does not offer the selected quality, the closest lower one is used.</p>
            </div>
          </div>}

          {selectedYouTubeTrack?.origin === "auto" && <Alert>
            <CircleExclamationPoint strokeWidth={2.25} className="mr-2 inline" />
            These captions are auto-generated. The frames are marked <strong>Automatic captions</strong> and link back to the exact YouTube timestamp so you can check the wording. Repeated rolling text and sound-only cues are removed; wording is never rewritten.
          </Alert>}

          {inspection && inspection.sampleCues.length > 0 && <div className="space-y-2">
            <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">Sample cues after cleanup</p>
            <ul className="grid gap-2">
              {inspection.sampleCues.map((cue) => <li key={cue.position} className="rounded-xl border-2 border-ink/15 bg-card p-3 text-sm">
                <p className="font-mono text-[0.6875rem] uppercase tracking-wider text-muted-foreground">{formatSubtitleTime(cue.startMs)}</p>
                <p className="mt-1 break-words">{cue.text}</p>
              </li>)}
            </ul>
            {(inspection.soundCueCount > 0 || inspection.duplicateCueCount > 0) && <p className="text-xs text-muted-foreground">
              Cleanup skipped {inspection.soundCueCount} sound-only cue{inspection.soundCueCount === 1 ? "" : "s"}
              {inspection.duplicateCueCount > 0 ? ` and removed ${inspection.duplicateCueCount} rolling duplicate${inspection.duplicateCueCount === 1 ? "" : "s"}` : ""}.
            </p>}
          </div>}

          <p className="text-xs text-muted-foreground">
            {captureFrames
              ? `The server downloads video-only ${youtubeHeight}p, writes one still per cue, then deletes the download after a clean run. The source stays for 48 hours if any cue fails so you can retry.`
              : `Stills will be generated later at ${youtubeHeight}p. The server downloads the captions now and only fetches the video when you request a frame.`}
          </p>

          <label htmlFor="youtube-capture-frames" className="flex items-start gap-3 rounded-xl border-2 border-ink/20 bg-muted/30 p-3 text-sm">
            <input id="youtube-capture-frames" type="checkbox" checked={captureFrames} onChange={(event) => setCaptureFrames(event.target.checked)} className="mt-1 size-4 accent-current" />
            <span>
              <span className="font-bold">Create still frames now</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                {captureFrames
                  ? "One image per cue, with the caption burned in. Slower, but ready to review in the Inbox."
                  : "Keep timestamps and captions only. Faster — generate a still from any moment whenever you need it."}
              </span>
            </span>
          </label>
        </>}

        {!captureSessionId && <div className="space-y-2">
          <HelpLabel htmlFor="video-session" label="session" help="Optional. Leave as No Session to send these frames to the ungrouped Inbox. Choosing a Session keeps the whole film together there.">Session (optional)</HelpLabel>
          <SessionCombobox id="video-session" label="Session (optional)" value={sessionId} onChange={setSessionId} />
          {mode === "youtube" && !sessionId && <label className="flex items-start gap-3 rounded-xl border-2 border-ink/15 bg-muted/30 p-3 text-sm">
            <input type="checkbox" checked={createSession} onChange={(event) => setCreateSession(event.target.checked)} className="mt-1 size-4 accent-current" />
            <span><span className="font-bold">Create a Session for this video</span><span className="mt-0.5 block text-xs text-muted-foreground">Uses the YouTube title, channel, and link as the Session source.</span></span>
          </label>}
        </div>}

        </SheetBody>
        <SheetFooter>
          {mutation.isError && <Alert className="mb-3">{mutation.error.message}</Alert>}
          <div className="flex justify-end gap-3">
            <SheetClose asChild><Button type="button" variant="ghost">Cancel</Button></SheetClose>
            <Button type="submit" disabled={!canSubmit}>{mutation.isPending ? "Queueing…" : "Queue import"}</Button>
          </div>
        </SheetFooter>
      </form>
      )}
    </SheetContent>
    </Sheet>

    <AlertDialog open={confirmPhoneClose} onOpenChange={setConfirmPhoneClose}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Stop this import?</AlertDialogTitle>
          <AlertDialogDescription>
            Leaving this dialog stops sending frames from this device. Frames that already reached the server stay where they were saved unless you tick the removal box first.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep importing</AlertDialogCancel>
          <Button variant="destructive" onClick={stopPhoneImport}>Stop import</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>;
}

function isYouTubeCookieError(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("code" in error)) return false;
  const code = (error as { code?: unknown }).code;
  return code === "YOUTUBE_AUTH_REQUIRED"
    || code === "YOUTUBE_NOT_CONFIGURED"
    || code === "YOUTUBE_COOKIES_NOT_CONFIGURED";
}

function youtubeTrackLanguage(language: string): string {
  const normalized = language.trim().toLowerCase().replace(/_/g, "-");
  if (normalized === "en-orig") return "English (original)";
  if (normalized === "en") return "English";
  if (normalized.startsWith("en-")) return `English (${normalized.slice(3).toUpperCase()})`;
  return language;
}

function findYouTubeTrack(
  inspection: YouTubeInspection,
  preference: { origin: "manual" | "auto"; language: string } | null,
): YouTubeCaptionTrack | null {
  if (!preference) return null;
  return inspection.tracks.find((track) =>
    track.origin === preference.origin && track.language === preference.language
  ) ?? null;
}

function formatDuration(milliseconds: number): string {
  const totalSeconds = Math.max(0, Math.round(milliseconds / 1_000));
  const hours = Math.floor(totalSeconds / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(0)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}
