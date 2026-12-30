import { ChevronDown } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { markdownToPlainText } from "@/lib/markdown";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import { MarkdownText } from "./markdown-text";

/** jsdom reports zero heights, so long test content still gets a toggle. */
const COLLAPSED_TEXT_LENGTH = 320;

type ExpandableMarkdownProps = {
  value: string | null | undefined;
  label?: ReactNode;
  className?: string;
  collapsedClassName?: string;
  expandLabel?: ReactNode;
  collapseLabel?: ReactNode;
  fallback?: ReactNode;
  /**
   * Render the collapsed preview as plain text until the caller knows the
   * block is on screen. Expanding always renders the full Markdown.
   */
  renderMarkdown?: boolean;
};

/**
 * Read-only Markdown with a short preview. The preview is clipped, not
 * truncated, so expanding keeps the same document in place. Collapsed content
 * is inert: links inside the hidden part cannot take focus before the reader
 * asks for the full text.
 */
export function ExpandableMarkdown({
  value,
  label,
  className,
  collapsedClassName = "max-h-24 sm:max-h-40",
  expandLabel = "Show full meaning",
  collapseLabel = "Show less",
  fallback,
  renderMarkdown = true,
}: ExpandableMarkdownProps) {
  const contentId = useId();
  const contentRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [measured, setMeasured] = useState(false);
  const [canExpand, setCanExpand] = useState(false);
  const text = value?.trim() ?? "";
  const showMarkdown = renderMarkdown || expanded;

  useLayoutEffect(() => {
    // A plain-text preview (renderMarkdown={false}) is only a placeholder for
    // an offscreen row: it has no toggle and needs no layout measurement.
    if (!showMarkdown || expanded || !text) return;
    const element = contentRef.current;
    if (!element) return;

    const measure = () => {
      const overflows = element.clientHeight > 0
        ? element.scrollHeight > element.clientHeight + 1
        : text.length > COLLAPSED_TEXT_LENGTH;
      setCanExpand(current => current === overflows ? current : overflows);
      setMeasured(true);
    };

    measure();
    // Plain previews returned before measuring; only rendered Markdown can
    // resize when an image or table settles.
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [expanded, text, showMarkdown]);

  if (!text) {
    if (fallback == null && label == null) return null;
    return <div>
      {label && <div className="flex flex-wrap items-center justify-between gap-2">{label}</div>}
      {fallback != null && <div className={cn("mt-2 break-words", className)}>{fallback}</div>}
    </div>;
  }

  const collapsed = !expanded;
  const clipped = collapsed && (!measured || canExpand);
  const showToggle = measured && canExpand;

  return <div>
    {(label || (expanded && showToggle)) && <div className="flex flex-wrap items-center justify-between gap-2">
      {label}
      {expanded && showToggle && <Button type="button" variant="ghost" size="sm" className="min-h-11 sm:min-h-9" aria-expanded={expanded} aria-controls={contentId} onClick={() => setExpanded(false)}>
        {collapseLabel}
        <ChevronDown strokeWidth={2.25} className="rotate-180" />
      </Button>}
    </div>}
    <div className="relative mt-2">
      <div id={contentId} ref={contentRef} inert={collapsed && showToggle} className={cn("overflow-hidden", clipped && collapsedClassName)}>
        {showMarkdown
          ? <MarkdownText value={value} fallback={fallback} {...(className ? { className } : {})} />
          : <p className={cn("break-words", className)}>{markdownToPlainText(value ?? "") || text}</p>}
      </div>
      {collapsed && showToggle && <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-card to-transparent sm:h-14" />}
    </div>
    {collapsed && showToggle && <Button type="button" variant="secondary" className="mt-2 w-full sm:w-auto" aria-expanded={expanded} aria-controls={contentId} onClick={() => setExpanded(true)}>
      {expandLabel}
      <ChevronDown strokeWidth={2.25} />
    </Button>}
  </div>;
}
