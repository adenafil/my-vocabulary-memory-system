import { FileText, LoaderCircle, Play, TriangleExclamationPoint, Upload } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { HelpLabel } from "@/components/ui/field-help";
import { Input } from "@/components/ui/input";
import { Sheet, SheetBody, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { IconSticker } from "@/components/ui/sticker";
import { isNetworkError } from "@/features/pwa/use-online-status";
import { SessionCombobox } from "@/features/sessions/session-combobox";
import { createSession, createUploadBatch } from "@/features/sessions/session-api";
import { uploadCapture, type PdfPageUploadMetadata } from "./capture-api";
import { PDF_PAGE_MAX_DIMENSION, PDF_UPLOAD_BATCH_SIZE, parsePdfPageSelection, pdfDocumentName, pdfTextFromItems, type PdfTextItemLike } from "./pdf-import";
import { PDFJS_ASSET_BASE_URL } from "virtual:wordkeep-pdfjs-assets";
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from "pdfjs-dist";

type SessionMode = "new" | "existing" | "none";

type LoadedPdf = {
  doc: PDFDocumentProxy;
  task: PDFDocumentLoadingTask;
  totalPages: number;
  documentName: string;
};

type ImportCounts = { saved: number; duplicates: number; failed: number };

const emptyCounts: ImportCounts = { saved: 0, duplicates: 0, failed: 0 };

let pdfJsModulePromise: Promise<typeof import("pdfjs-dist")> | null = null;

function loadPdfJs() {
  pdfJsModulePromise ??= (async () => {
    const [pdfjs, worker] = await Promise.all([
      import("pdfjs-dist"),
      import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
    ]);
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    return pdfjs;
  })().catch(error => {
    pdfJsModulePromise = null;
    throw error;
  });
  return pdfJsModulePromise;
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) resolve(blob);
      else reject(new Error("This page could not be rendered as an image."));
    }, "image/png");
  });
}

async function renderPdfPage(loaded: LoadedPdf, pageNumber: number): Promise<{ file: File; metadata: PdfPageUploadMetadata }> {
  const page = await loaded.doc.getPage(pageNumber);
  try {
    const baseViewport = page.getViewport({ scale: 1 });
    const scale = PDF_PAGE_MAX_DIMENSION / Math.max(baseViewport.width, baseViewport.height);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Page rendering is not available in this browser.");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, viewport }).promise;
    const [blob, textContent] = await Promise.all([canvasToBlob(canvas), page.getTextContent()]);
    const items: PdfTextItemLike[] = textContent.items.flatMap(item => (
      "str" in item && Array.isArray(item.transform)
        ? [{ str: item.str, transform: item.transform.map(Number), width: Number(item.width), height: Number(item.height), hasEOL: item.hasEOL }]
        : []
    ));
    const { pageText, spans } = pdfTextFromItems(items, baseViewport);
    return {
      file: new File([blob], `page-${pageNumber}.png`, { type: "image/png" }),
      metadata: {
        pageNumber,
        pageCount: loaded.totalPages,
        documentName: loaded.documentName,
        pageText,
        textSpans: spans.filter(span => span.text.length <= 2_000).slice(0, 10_000),
      },
    };
  } finally {
    page.cleanup();
  }
}

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

export function PdfImportDialog({ captureSessionId = null }: { captureSessionId?: string | null }) {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [pdfInfo, setPdfInfo] = useState<{ totalPages: number; documentName: string } | null>(null);
  const [pagesInput, setPagesInput] = useState("");
  const [sessionMode, setSessionMode] = useState<SessionMode>("new");
  const [sessionName, setSessionName] = useState("");
  const [existingSessionId, setExistingSessionId] = useState<string | null>(null);
  const [loadingPdf, setLoadingPdf] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [counts, setCounts] = useState<ImportCounts>(emptyCounts);
  const [progress, setProgress] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const docRef = useRef<LoadedPdf | null>(null);
  const createdSessionRef = useRef<string | null>(null);
  const loadTokenRef = useRef(0);
  const importingRef = useRef(false);
  const cancelRef = useRef(false);
  const queryClient = useQueryClient();

  const selection = useMemo(
    () => parsePdfPageSelection(pagesInput, pdfInfo?.totalPages ?? 0),
    [pagesInput, pdfInfo?.totalPages],
  );
  const sessionReady = Boolean(captureSessionId)
    || sessionMode === "none"
    || (sessionMode === "new" && sessionName.trim().length > 0)
    || (sessionMode === "existing" && existingSessionId !== null);
  const canImport = Boolean(file && pdfInfo && !loadingPdf && !selection.error && selection.pages.length > 0 && sessionReady && !importing);
  const processedCount = counts.saved + counts.duplicates + counts.failed;

  const destroyDocument = () => {
    const loaded = docRef.current;
    docRef.current = null;
    if (loaded) void loaded.task.destroy().catch(() => {});
  };

  const reset = () => {
    if (importingRef.current) return;
    loadTokenRef.current += 1;
    createdSessionRef.current = null;
    destroyDocument();
    setFile(null);
    setPdfInfo(null);
    setPagesInput("");
    setSessionMode("new");
    setSessionName("");
    setExistingSessionId(null);
    setLoadingPdf(false);
    setLoadError(null);
    setCounts(emptyCounts);
    setProgress(null);
    setImportError(null);
    setDragging(false);
    cancelRef.current = false;
  };

  const onOpenChange = (next: boolean) => {
    if (!next && importingRef.current) return;
    setOpen(next);
    if (!next) reset();
  };

  const networkMessage = (error: unknown, fallback: string) => (
    isNetworkError(error) ? "Offline — try again when reconnected." : error instanceof Error ? error.message : fallback
  );

  const chooseFile = (next: File | null) => {
    if (!next || importingRef.current) return;
    loadTokenRef.current += 1;
    const token = loadTokenRef.current;
    createdSessionRef.current = null;
    destroyDocument();
    setPdfInfo(null);
    setSessionName("");
    setPagesInput("");
    setCounts(emptyCounts);
    setProgress(null);
    setImportError(null);
    setLoadError(null);
    setFile(next);
    if (next.type !== "application/pdf" && !/\.pdf$/i.test(next.name)) {
      setLoadError("Choose a PDF file.");
      return;
    }
    setLoadingPdf(true);
    void (async () => {
      try {
        const pdfjs = await loadPdfJs();
        const data = new Uint8Array(await next.arrayBuffer());
        const task = pdfjs.getDocument({
          data,
          // Scanned PDFs decode JBIG2/JPEG2000 images through these wasm
          // modules and load CMaps/fonts/ICC profiles from the same base;
          // without the URLs the worker fails with "JBig2 failed to
          // initialize" and renders blank pages.
          wasmUrl: `${PDFJS_ASSET_BASE_URL}wasm/`,
          cMapUrl: `${PDFJS_ASSET_BASE_URL}cmaps/`,
          cMapPacked: true,
          standardFontDataUrl: `${PDFJS_ASSET_BASE_URL}standard_fonts/`,
          iccUrl: `${PDFJS_ASSET_BASE_URL}iccs/`,
        });
        const doc = await task.promise;
        if (token !== loadTokenRef.current) {
          void task.destroy().catch(() => {});
          return;
        }
        let title: string | null = null;
        try {
          const metadata = await doc.getMetadata();
          const info = metadata.info as { Title?: unknown } | undefined;
          title = typeof info?.Title === "string" ? info.Title : null;
        } catch {
          title = null;
        }
        if (token !== loadTokenRef.current) {
          void task.destroy().catch(() => {});
          return;
        }
        const documentName = pdfDocumentName(title, next.name);
        docRef.current = { doc, task, totalPages: doc.numPages, documentName };
        setPdfInfo({ totalPages: doc.numPages, documentName });
        setSessionName(documentName);
      } catch (error) {
        if (token !== loadTokenRef.current) return;
        setLoadError(networkMessage(error, "This PDF could not be read. It may be damaged or password-protected."));
      } finally {
        if (token === loadTokenRef.current) setLoadingPdf(false);
      }
    })();
  };

  const resolveSessionId = async (): Promise<string | null> => {
    if (captureSessionId) return captureSessionId;
    if (sessionMode === "existing") return existingSessionId;
    if (sessionMode === "none") return null;
    // A retry after partial failures reuses the Session from the first
    // attempt instead of creating an orphan beside the imported pages.
    if (createdSessionRef.current) return createdSessionRef.current;
    const { session } = await createSession({
      name: sessionName.trim(),
      sourceType: "PDF",
      sourceTitle: pdfInfo?.documentName ?? null,
      sourceDetail: null,
      sourceUrl: null,
      encounteredAt: null,
    });
    createdSessionRef.current = session.id;
    return session.id;
  };

  const startImport = async () => {
    const loaded = docRef.current;
    if (!loaded || !pdfInfo || importingRef.current || selection.error || selection.pages.length === 0) return;
    importingRef.current = true;
    cancelRef.current = false;
    setImporting(true);
    setImportError(null);
    setCounts(emptyCounts);
    const pages = selection.pages;
    let saved = 0;
    let duplicates = 0;
    let failed = 0;
    let firstFailure: string | null = null;
    let stopped = false;
    try {
      const sessionId = await resolveSessionId();
      for (let start = 0; start < pages.length && !cancelRef.current; start += PDF_UPLOAD_BATCH_SIZE) {
        const chunk = pages.slice(start, start + PDF_UPLOAD_BATCH_SIZE);
        let batchId: string;
        try {
          const { batch } = await createUploadBatch(chunk.length, sessionId);
          batchId = batch.id;
        } catch (error) {
          failed += chunk.length;
          firstFailure ??= networkMessage(error, "Could not start the upload.");
          setCounts({ saved, duplicates, failed });
          break;
        }
        for (const [position, pageNumber] of chunk.entries()) {
          if (cancelRef.current) {
            stopped = true;
            break;
          }
          setProgress(`Rendering page ${pageNumber} of ${loaded.totalPages}…`);
          try {
            const rendered = await renderPdfPage(loaded, pageNumber);
            if (cancelRef.current) {
              stopped = true;
              break;
            }
            setProgress(`Uploading page ${pageNumber} of ${loaded.totalPages}…`);
            const result = await uploadCapture(rendered.file, { id: batchId, position }, rendered.metadata);
            if (result.duplicate) duplicates += 1;
            else saved += 1;
          } catch (error) {
            failed += 1;
            firstFailure ??= networkMessage(error, "A page could not be imported.");
          }
          setCounts({ saved, duplicates, failed });
        }
        if (cancelRef.current) stopped = true;
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["captures"] }),
        queryClient.invalidateQueries({ queryKey: ["capture-counts"] }),
        queryClient.invalidateQueries({ queryKey: ["sessions"] }),
        queryClient.invalidateQueries({ queryKey: ["stats-activity"] }),
      ]);
      const summary = `${saved} saved${duplicates > 0 ? ` · ${duplicates} duplicate` : ""}${failed > 0 ? ` · ${failed} failed` : ""}`;
      if (stopped || cancelRef.current) {
        toast.warning(`PDF import stopped. ${summary}.`);
        setProgress(`Stopped · ${summary}.`);
        return;
      }
      if (failed > 0) {
        setImportError(firstFailure ?? "Some pages could not be imported.");
        setProgress(`Finished with errors · ${summary}.`);
        toast.error(`PDF import finished with errors. ${summary}.`);
        return;
      }
      toast.success(duplicates > 0 && saved === 0
        ? `These ${pages.length} pages were already saved.`
        : `Imported ${saved} PDF page${saved === 1 ? "" : "s"}${duplicates > 0 ? ` (${duplicates} duplicate${duplicates === 1 ? "" : "s"} skipped)` : ""}.`);
      setOpen(false);
      importingRef.current = false;
      reset();
    } catch (error) {
      setImportError(networkMessage(error, "This PDF could not be imported."));
      setProgress(null);
    } finally {
      importingRef.current = false;
      setImporting(false);
    }
  };

  const progressPercent = selection.pages.length > 0
    ? Math.min(100, Math.round((processedCount / Math.max(selection.pages.length, processedCount || 1)) * 100))
    : 0;

  return <Sheet open={open} onOpenChange={onOpenChange}>
    <SheetTrigger asChild><Button variant="secondary" className="w-full sm:w-auto"><FileText strokeWidth={2.25} /> Import PDF</Button></SheetTrigger>
    <SheetContent className="sm:w-[min(720px,calc(100%-2rem))]">
      <SheetHeader>
        <SheetTitle>Import a PDF</SheetTitle>
        <SheetDescription>Each selected page becomes one image capture with its page number and selectable text. The PDF itself is never stored. Pages without a text layer can still use “Extract from screenshot” afterwards.</SheetDescription>
      </SheetHeader>
      <SheetBody className="grid content-start gap-5">
        <button
          type="button"
          disabled={importing || loadingPdf}
          className={`grid min-h-32 w-full place-items-center rounded-2xl border-2 border-dashed p-6 text-center transition-colors disabled:cursor-wait disabled:opacity-55 ${dragging ? "border-ink bg-sticker-yellow/30" : "border-ink bg-muted/50 hover:bg-secondary"}`}
          onClick={() => inputRef.current?.click()}
          onDragOver={event => { event.preventDefault(); if (!importing) setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={event => { event.preventDefault(); setDragging(false); chooseFile(event.dataTransfer.files?.[0] ?? null); }}
        >
          <span className="block">
            <IconSticker tone="yellow" size="lg" className="mx-auto"><Upload size={26} strokeWidth={2.25} /></IconSticker>
            <strong className="mt-3 block">{file ? file.name : "Drop a PDF or browse"}</strong>
            <small className="mt-1 block text-muted-foreground">{file ? formatFileSize(file.size) : "Read here in your browser; only page images are uploaded"}</small>
          </span>
        </button>
        <input ref={inputRef} type="file" accept="application/pdf,.pdf" hidden disabled={importing || loadingPdf} onChange={event => { chooseFile(event.target.files?.[0] ?? null); event.target.value = ""; }} />

        {loadingPdf && <p role="status" className="flex items-center gap-2 font-mono text-xs uppercase tracking-wider text-muted-foreground"><LoaderCircle className="animate-spin" size={16} /> Reading PDF…</p>}
        {loadError && <Alert><TriangleExclamationPoint strokeWidth={2.25} className="mr-2 inline" />{loadError}</Alert>}

        {pdfInfo && <>
          <div className="rounded-xl border-2 border-ink/20 bg-muted/40 p-3 text-sm">
            <p className="font-bold">{pdfInfo.documentName}</p>
            <p className="mt-0.5 text-muted-foreground">{pdfInfo.totalPages} page{pdfInfo.totalPages === 1 ? "" : "s"} · {file ? formatFileSize(file.size) : ""}</p>
          </div>

          <div className="space-y-2">
            <HelpLabel htmlFor="pdf-pages" label="pages" help="Leave blank to import every page. Otherwise enter page numbers and ranges, such as 1, 3-5, 9.">Pages</HelpLabel>
            <Input id="pdf-pages" inputMode="text" value={pagesInput} disabled={importing} onChange={event => setPagesInput(event.target.value)} placeholder={`All ${pdfInfo.totalPages} pages`} aria-describedby="pdf-pages-help" />
            {selection.error
              ? <p id="pdf-pages-help" role="alert" className="text-sm font-semibold text-destructive">{selection.error}</p>
              : <p id="pdf-pages-help" aria-live="polite" className="text-sm text-muted-foreground">{pagesInput.trim() ? `${selection.pages.length} of ${pdfInfo.totalPages} pages selected` : `All ${pdfInfo.totalPages} pages`}</p>}
          </div>

          {captureSessionId ? (
            <p className="rounded-xl border-2 border-ink bg-sticker-cyan/20 p-3 text-sm text-muted-foreground">Pages will be saved to the Session you are viewing.</p>
          ) : <fieldset className="space-y-2" disabled={importing}>
            <legend className="mb-1 text-sm font-bold">Session</legend>
            <div className="grid gap-2">
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border-2 border-ink/20 bg-muted/30 p-3 text-sm">
                <input type="radio" name="pdf-session-mode" value="new" checked={sessionMode === "new"} onChange={() => setSessionMode("new")} className="mt-1 size-4 accent-current" />
                <span><span className="font-bold">New Session</span><span className="mt-0.5 block text-xs text-muted-foreground">One Session for this document, named after it.</span></span>
              </label>
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border-2 border-ink/20 bg-muted/30 p-3 text-sm">
                <input type="radio" name="pdf-session-mode" value="existing" checked={sessionMode === "existing"} onChange={() => setSessionMode("existing")} className="mt-1 size-4 accent-current" />
                <span><span className="font-bold">Existing Session</span><span className="mt-0.5 block text-xs text-muted-foreground">Add the pages to a Session you already have.</span></span>
              </label>
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border-2 border-ink/20 bg-muted/30 p-3 text-sm">
                <input type="radio" name="pdf-session-mode" value="none" checked={sessionMode === "none"} onChange={() => setSessionMode("none")} className="mt-1 size-4 accent-current" />
                <span><span className="font-bold">No Session</span><span className="mt-0.5 block text-xs text-muted-foreground">Send the pages to the ungrouped Inbox.</span></span>
              </label>
            </div>
            {sessionMode === "new" && <div className="space-y-2">
              <HelpLabel htmlFor="pdf-session-name" label="session name" help="The new Session is named after the PDF title, or the filename when the PDF has no title.">Session name</HelpLabel>
              <Input id="pdf-session-name" value={sessionName} maxLength={500} onChange={event => setSessionName(event.target.value)} placeholder={pdfInfo.documentName} />
            </div>}
            {sessionMode === "existing" && <div className="space-y-2">
              <HelpLabel htmlFor="pdf-session" label="session" help="Choose where these pages belong.">Session</HelpLabel>
              <SessionCombobox id="pdf-session" label="Session" value={existingSessionId} onChange={setExistingSessionId} disabled={importing} />
            </div>}
          </fieldset>}
        </>}

        {(importing || processedCount > 0 || progress || importError) && <div className="space-y-2">
          {importError && <Alert><TriangleExclamationPoint strokeWidth={2.25} className="mr-2 inline" />{importError}</Alert>}
          <div className="h-3 overflow-hidden rounded-full border-2 border-ink bg-muted" role="progressbar" aria-valuenow={progressPercent} aria-valuemin={0} aria-valuemax={100} aria-label="PDF import progress">
            <div className="h-full bg-sticker-lime transition-[width]" style={{ width: `${progressPercent}%` }} />
          </div>
          <p aria-live="polite" className="font-mono text-[0.6875rem] font-bold uppercase tracking-wider text-muted-foreground">
            {progress ?? "Ready"} · {counts.saved} saved{counts.duplicates > 0 ? ` · ${counts.duplicates} duplicate` : ""}{counts.failed > 0 ? ` · ${counts.failed} failed` : ""}
          </p>
        </div>}
      </SheetBody>
      <SheetFooter>
        <div className="flex flex-wrap items-center justify-end gap-3">
          {importing
            ? <Button type="button" variant="destructive" onClick={() => { cancelRef.current = true; setProgress("Stopping after the current page…"); }}>Stop import</Button>
            : <SheetClose asChild><Button type="button" variant="secondary">Cancel</Button></SheetClose>}
          <Button type="button" disabled={!canImport} onClick={() => void startImport()}>
            {importing ? "Importing…" : <><Play strokeWidth={2.25} /> {selection.pages.length > 0 && pdfInfo ? `Import ${selection.pages.length} page${selection.pages.length === 1 ? "" : "s"}` : "Import PDF"}</>}
          </Button>
        </div>
      </SheetFooter>
    </SheetContent>
  </Sheet>;
}
