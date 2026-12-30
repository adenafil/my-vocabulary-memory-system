import { useId, useRef, useState, type ClipboardEvent, type ComponentProps, type KeyboardEvent, type ReactNode } from "react";
import { stripOuterMarkdownFence } from "@/lib/markdown";
import { cn } from "@/lib/utils";
import { MarkdownText } from "./markdown-text";
import { Textarea } from "./textarea";

type MarkdownTextareaProps = ComponentProps<"textarea"> & {
  /** Which mode the editor starts in. Existing forms keep Write; import previews open rendered. */
  initialMode?: "write" | "preview";
  /** The latest form value, used by Preview while the textarea stays uncontrolled. */
  previewValue?: string;
  previewFallback?: ReactNode;
};

export function MarkdownTextarea({ id, className, initialMode = "write", previewValue, previewFallback = "Nothing to preview yet.", onPaste, ...props }: MarkdownTextareaProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const writeTabId = `${fieldId}-write-tab`;
  const previewTabId = `${fieldId}-preview-tab`;
  const writePanelId = `${fieldId}-write-panel`;
  const previewPanelId = `${fieldId}-preview-panel`;
  const writeTabRef = useRef<HTMLButtonElement>(null);
  const previewTabRef = useRef<HTMLButtonElement>(null);
  const [mode, setMode] = useState<"write" | "preview">(initialMode);
  const previewing = mode === "preview";
  const fallbackValue = typeof props.value === "string" ? props.value : typeof props.defaultValue === "string" ? props.defaultValue : "";
  const previewText = previewValue ?? fallbackValue;

  const focusMode = (next: "write" | "preview") => {
    setMode(next);
    (next === "write" ? writeTabRef : previewTabRef).current?.focus();
  };

  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const arrow = event.key === "ArrowRight" || event.key === "ArrowDown" || event.key === "ArrowLeft" || event.key === "ArrowUp";
    if (!arrow && event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    // Page-level arrow shortcuts must not also act on the same keystroke.
    event.stopPropagation();
    if (event.key === "Home") focusMode("write");
    else if (event.key === "End") focusMode("preview");
    else focusMode(previewing ? "write" : "preview");
  };

  const onPasteMarkdown = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    onPaste?.(event);
    if (event.defaultPrevented) return;

    const pasted = event.clipboardData?.getData("text/plain") ?? "";
    const stripped = stripOuterMarkdownFence(pasted);
    if (stripped === pasted) return;

    event.preventDefault();
    const textarea = event.currentTarget;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const nextValue = `${textarea.value.slice(0, start)}${stripped}${textarea.value.slice(end)}`;
    const setValue = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set;
    if (setValue) setValue.call(textarea, nextValue);
    else textarea.value = nextValue;
    textarea.selectionStart = start + stripped.length;
    textarea.selectionEnd = start + stripped.length;
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  };

  return <div className="space-y-2">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-xs leading-relaxed text-muted-foreground">Markdown is supported. Use <code className="font-mono text-[0.9em]">**bold**</code>, <code className="font-mono text-[0.9em]">*italic*</code>, lists, and links. Line breaks are kept.</p>
      <div role="tablist" aria-label={`Editing mode for ${fieldId}`} className="inline-flex shrink-0 rounded-lg border-2 border-ink bg-card p-0.5 shadow-hard-sm">
        <button type="button" role="tab" id={writeTabId} aria-selected={!previewing} aria-controls={writePanelId} tabIndex={previewing ? -1 : 0} ref={writeTabRef} onKeyDown={onTabKeyDown} className={cn("rounded-md px-2.5 py-1.5 font-mono text-[0.6875rem] font-bold uppercase tracking-[0.08em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50", previewing ? "text-muted-foreground hover:bg-secondary" : "bg-primary text-primary-foreground")} onClick={() => setMode("write")}>Write</button>
        <button type="button" role="tab" id={previewTabId} aria-selected={previewing} aria-controls={previewPanelId} tabIndex={previewing ? 0 : -1} ref={previewTabRef} onKeyDown={onTabKeyDown} className={cn("rounded-md px-2.5 py-1.5 font-mono text-[0.6875rem] font-bold uppercase tracking-[0.08em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50", previewing ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-secondary")} onClick={() => setMode("preview")}>Preview</button>
      </div>
    </div>
    <div id={writePanelId} role="tabpanel" aria-labelledby={writeTabId} hidden={previewing}><Textarea id={fieldId} className={className} {...props} onPaste={onPasteMarkdown} /></div>
    <div id={previewPanelId} role="tabpanel" aria-labelledby={previewTabId} hidden={!previewing} className="min-h-28 rounded-xl border-2 border-dashed border-ink/40 bg-muted/30 p-3">{previewing && <MarkdownText value={previewText} fallback={previewFallback} />}</div>
  </div>;
}
