import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { extractCaptureText, type OcrRegion } from "@/features/captures/capture-api";
import { useFinePointer } from "@/lib/use-fine-pointer";

export type OcrApplyMode = "fill" | "replace" | "append";
export type OcrDialogMode = "context" | "prompt";

type OcrCropDialogProps = {
  open: boolean;
  captureId: string;
  imageUrl: string;
  existingContext?: string;
  mode?: OcrDialogMode;
  onOpenChange: (open: boolean) => void;
  onApply?: (text: string, mode: OcrApplyMode) => void;
  onCopyPrompt?: (text: string) => Promise<boolean>;
};

/** Generous subtitle band: most film subtitles sit inside the bottom fifth. */
const DEFAULT_REGION: OcrRegion = { x: 0.12, y: 0.79, width: 0.76, height: 0.19 };
const FULL_REGION: OcrRegion = { x: 0, y: 0, width: 1, height: 1 };
const MIN_REGION_WIDTH = 0.03;
const MIN_REGION_HEIGHT = 0.02;
const LOW_CONFIDENCE = 60;

type DragMode = "move" | "draw" | "nw" | "ne" | "sw" | "se";
type DragCorner = Extract<DragMode, "nw" | "ne" | "sw" | "se">;

type DragState = {
  mode: DragMode;
  pointerId: number;
  anchor: { x: number; y: number };
  startRegion: OcrRegion;
};

const CORNERS: ReadonlyArray<{ mode: DragCorner; left: string; top: string; cursor: string }> = [
  { mode: "nw", left: "0%", top: "0%", cursor: "cursor-nwse-resize" },
  { mode: "ne", left: "100%", top: "0%", cursor: "cursor-nesw-resize" },
  { mode: "sw", left: "0%", top: "100%", cursor: "cursor-nesw-resize" },
  { mode: "se", left: "100%", top: "100%", cursor: "cursor-nwse-resize" },
];

const percent = (value: number) => `${value * 100}%`;

/**
 * The mean word confidence cannot see isolated misreads: one junk word next
 * to a half line of confident words still lands the mean near 90%, so the
 * warnings must be able to name weak words on their own.
 */
function lowConfidenceLabel(confidence: number, weakWords: number): string {
  const weak = weakWords > 0 ? `, ${weakWords} ${weakWords === 1 ? "word" : "words"} read poorly` : "";
  return `Low confidence (${confidence}%${weak}). Check the words, or adjust the crop and try again.`;
}

function weakWordLabel(weakWords: number): string {
  return `${weakWords} ${weakWords === 1 ? "word" : "words"} read poorly. Check them before applying the text.`;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

export function OcrCropDialog({ open, captureId, imageUrl, existingContext = "", mode = "context", onOpenChange, onApply, onCopyPrompt }: OcrCropDialogProps) {
  const finePointer = useFinePointer();
  const [step, setStep] = useState<"crop" | "result">("crop");
  const [region, setRegion] = useState<OcrRegion>(DEFAULT_REGION);
  const [text, setText] = useState("");
  const [confidence, setConfidence] = useState<number | null>(null);
  const [weakWords, setWeakWords] = useState(0);
  const [pendingAction, setPendingAction] = useState<"crop" | "full" | null>(null);
  const [copying, setCopying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const regionRef = useRef(region);
  regionRef.current = region;
  const pending = pendingAction !== null;

  useEffect(() => {
    if (!open) return;
    setStep("crop");
    setRegion(DEFAULT_REGION);
    setText("");
    setConfidence(null);
    setWeakWords(0);
    setPendingAction(null);
    setCopying(false);
    setError(null);
    dragRef.current = null;
  }, [open]);

  const pointFor = (event: ReactPointerEvent): { x: number; y: number } | null => {
    const frame = frameRef.current;
    if (!frame) return null;
    const bounds = frame.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return null;
    return {
      x: clamp((event.clientX - bounds.left) / bounds.width, 0, 1),
      y: clamp((event.clientY - bounds.top) / bounds.height, 0, 1),
    };
  };

  const beginDrag = (event: ReactPointerEvent, mode: DragMode) => {
    if (step !== "crop" || pending) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const point = pointFor(event);
    if (!point) return;
    event.preventDefault();
    event.stopPropagation();
    frameRef.current?.setPointerCapture?.(event.pointerId);
    dragRef.current = { mode, pointerId: event.pointerId, anchor: point, startRegion: regionRef.current };
    if (mode === "draw") setRegion({ x: point.x, y: point.y, width: 0, height: 0 });
  };

  const onPointerMove = (event: ReactPointerEvent) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const point = pointFor(event);
    if (!point) return;
    const start = drag.startRegion;

    if (drag.mode === "move") {
      setRegion({
        x: clamp(start.x + point.x - drag.anchor.x, 0, 1 - start.width),
        y: clamp(start.y + point.y - drag.anchor.y, 0, 1 - start.height),
        width: start.width,
        height: start.height,
      });
      return;
    }

    if (drag.mode === "draw") {
      setRegion({
        x: Math.min(drag.anchor.x, point.x),
        y: Math.min(drag.anchor.y, point.y),
        width: Math.abs(point.x - drag.anchor.x),
        height: Math.abs(point.y - drag.anchor.y),
      });
      return;
    }

    let left = start.x;
    let top = start.y;
    let right = start.x + start.width;
    let bottom = start.y + start.height;
    if (drag.mode === "nw" || drag.mode === "sw") left = Math.min(point.x, right - MIN_REGION_WIDTH);
    if (drag.mode === "ne" || drag.mode === "se") right = Math.max(point.x, left + MIN_REGION_WIDTH);
    if (drag.mode === "nw" || drag.mode === "ne") top = Math.min(point.y, bottom - MIN_REGION_HEIGHT);
    if (drag.mode === "sw" || drag.mode === "se") bottom = Math.max(point.y, top + MIN_REGION_HEIGHT);
    left = clamp(left, 0, 1 - MIN_REGION_WIDTH);
    top = clamp(top, 0, 1 - MIN_REGION_HEIGHT);
    right = clamp(right, left + MIN_REGION_WIDTH, 1);
    bottom = clamp(bottom, top + MIN_REGION_HEIGHT, 1);
    setRegion({ x: left, y: top, width: right - left, height: bottom - top });
  };

  const endDrag = (event: ReactPointerEvent) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (drag.mode === "draw") {
      setRegion(current => (
        current.width < MIN_REGION_WIDTH || current.height < MIN_REGION_HEIGHT ? drag.startRegion : current
      ));
    }
  };

  const extract = async (target: OcrRegion, action: "crop" | "full") => {
    if (pending) return;
    setPendingAction(action);
    setError(null);
    if (action === "full") setRegion(FULL_REGION);
    try {
      const result = await extractCaptureText(captureId, target);
      setText(result.text);
      setConfidence(result.confidence);
      setWeakWords(result.weakWords);
      setStep("result");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Text extraction failed.");
    } finally {
      setPendingAction(null);
    }
  };

  const apply = (applyMode: OcrApplyMode) => {
    const value = text.trim();
    if (!value || !onApply) return;
    onApply(value, applyMode);
    onOpenChange(false);
  };

  const copyPrompt = async () => {
    const value = text.trim();
    if (!value || !onCopyPrompt || copying) return;
    setCopying(true);
    setError(null);
    try {
      if (await onCopyPrompt(value)) onOpenChange(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not copy the prompt.");
    } finally {
      setCopying(false);
    }
  };

  const handleOpenChange = (next: boolean) => {
    if (pending || copying) return;
    onOpenChange(next);
  };

  const isPrompt = mode === "prompt";
  const hasExistingContext = existingContext.trim().length > 0;
  const dimRight = Math.max(0, 1 - region.x - region.width);
  const dimBottom = Math.max(0, 1 - region.y - region.height);

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="w-[min(760px,calc(100%-2rem))]">
        <DialogHeader>
          <DialogTitle>{step === "crop" ? "Extract subtitle text" : "Check the extracted text"}</DialogTitle>
          <DialogDescription>
            {step === "crop"
              ? "Drag the box around the whole subtitle, including a little space above and below the letters. A box that clips the letters reads worse."
              : isPrompt
                ? "Fix any misread words first. The text goes into the AI prompt and is saved to Context when you copy it."
                : "Fix any misread words first. Nothing is saved until you save the capture."}
          </DialogDescription>
        </DialogHeader>

        {step === "crop" ? (
          <>
            <DialogBody className="space-y-4">
            <div
              ref={frameRef}
              className="relative mx-auto w-fit max-w-full touch-none select-none"
              onPointerDown={event => beginDrag(event, "draw")}
              onPointerMove={onPointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
            >
              <img
                src={imageUrl}
                alt="Screenshot to crop for text extraction"
                draggable={false}
                className="block max-h-[48dvh] w-auto max-w-full rounded-md"
              />
              <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 bg-ink/55" style={{ height: percent(region.y) }} />
              <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 bg-ink/55" style={{ height: percent(dimBottom) }} />
              <div aria-hidden="true" className="pointer-events-none absolute left-0 bg-ink/55" style={{ top: percent(region.y), width: percent(region.x), height: percent(region.height) }} />
              <div aria-hidden="true" className="pointer-events-none absolute right-0 bg-ink/55" style={{ top: percent(region.y), width: percent(dimRight), height: percent(region.height) }} />
              <div
                role="group"
                aria-label="Subtitle crop selection"
                className="absolute cursor-move border-2 border-sticker-yellow bg-sticker-yellow/10"
                style={{ left: percent(region.x), top: percent(region.y), width: percent(region.width), height: percent(region.height) }}
                onPointerDown={event => beginDrag(event, "move")}
              >
                {CORNERS.map(corner => (
                  <span
                    key={corner.mode}
                    aria-hidden="true"
                    className={`absolute size-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-ink !bg-sticker-yellow shadow-hard-sm ${corner.cursor}`}
                    style={{ left: corner.left, top: corner.top }}
                    onPointerDown={event => beginDrag(event, corner.mode)}
                  />
                ))}
              </div>
            </div>

            <p className="text-center font-mono text-[0.6875rem] uppercase tracking-[0.12em] text-muted-foreground">
              Drag to redraw · drag the box to move · corners to resize
            </p>

            {error !== null && <p role="alert" className="text-sm font-semibold text-destructive">{error}</p>}
            </DialogBody>

            <DialogFooter>
              <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="justify-self-start"
                  onClick={() => setRegion(DEFAULT_REGION)}
                  disabled={pending}
                >
                  Reset box
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="justify-self-end sm:ml-auto"
                  onClick={() => handleOpenChange(false)}
                  disabled={pending}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  className="col-span-2"
                  onClick={() => void extract(FULL_REGION, "full")}
                  disabled={pending}
                >
                  {pendingAction === "full" ? "Reading full image…" : "Extract full image"}
                </Button>
                <Button
                  type="button"
                  className="col-span-2"
                  onClick={() => void extract(region, "crop")}
                  disabled={pending}
                >
                  {pendingAction === "crop" ? "Reading subtitle…" : "Extract text"}
                </Button>
              </div>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogBody className="space-y-4">
            {text.trim().length > 0 ? (
              <>
                <Textarea
                  aria-label="Extracted subtitle text"
                  rows={4}
                  autoFocus={finePointer}
                  value={text}
                  onChange={event => setText(event.target.value)}
                />
                {confidence !== null && (confidence < LOW_CONFIDENCE || weakWords > 0) && (
                  <p className="rounded-lg border-2 border-sticker-ink bg-sticker-yellow/50 p-3 text-sm font-medium">
                    {confidence < LOW_CONFIDENCE && lowConfidenceLabel(confidence, weakWords)}
                    {confidence >= LOW_CONFIDENCE && weakWordLabel(weakWords)}
                  </p>
                )}
              </>
            ) : (
              <p className="rounded-lg border-2 border-dashed border-ink/40 p-4 text-sm text-muted-foreground">
                No text found in that area. Adjust the box or try the full image, then extract again.
              </p>
            )}

            {error !== null && <p role="alert" className="text-sm font-semibold text-destructive">{error}</p>}
            </DialogBody>

            <DialogFooter>
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button type="button" variant="ghost" onClick={() => setStep("crop")} disabled={copying}>Adjust crop</Button>
                {isPrompt ? (
                  <Button type="button" onClick={() => void copyPrompt()} disabled={!text.trim() || copying || !onCopyPrompt}>
                    {copying ? "Copying…" : "Copy AI prompt"}
                  </Button>
                ) : hasExistingContext ? (
                  <>
                    <Button type="button" variant="secondary" onClick={() => apply("append")} disabled={!text.trim()}>
                      Append below
                    </Button>
                    <Button type="button" onClick={() => apply("replace")} disabled={!text.trim()}>
                      Replace context
                    </Button>
                  </>
                ) : (
                  <Button type="button" onClick={() => apply("fill")} disabled={!text.trim()}>
                    Fill context
                  </Button>
                )}
              </div>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
