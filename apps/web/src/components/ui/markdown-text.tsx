import { memo, useEffect, useId, useRef, type ReactNode } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import { normalizeInlineListMarkers, stripOuterMarkdownFence } from "@/lib/markdown";
import { applyCssHighlight, clearCssHighlight, type TextHighlightRange } from "@/lib/markdown-highlight";
import { cn } from "@/lib/utils";

const REMARK_PLUGINS = [remarkGfm, remarkBreaks];

const MARKDOWN_COMPONENTS: Components = {
  h1: ({ node: _node, className, ...props }) => <h1 {...props} className={cn("mt-4 text-xl font-black tracking-[-0.03em] first:mt-0", className)} />,
  h2: ({ node: _node, className, ...props }) => <h2 {...props} className={cn("mt-4 text-lg font-black tracking-[-0.03em] first:mt-0", className)} />,
  h3: ({ node: _node, className, ...props }) => <h3 {...props} className={cn("mt-3 text-base font-black first:mt-0", className)} />,
  h4: ({ node: _node, className, ...props }) => <h4 {...props} className={cn("mt-3 text-sm font-black uppercase tracking-[0.08em] first:mt-0", className)} />,
  h5: ({ node: _node, className, ...props }) => <h5 {...props} className={cn("mt-3 text-sm font-bold first:mt-0", className)} />,
  h6: ({ node: _node, className, ...props }) => <h6 {...props} className={cn("mt-3 text-xs font-bold uppercase tracking-[0.08em] first:mt-0", className)} />,
  p: ({ node: _node, className, ...props }) => <p {...props} className={cn("mt-2 leading-relaxed first:mt-0", className)} />,
  ul: ({ node: _node, className, ...props }) => <ul {...props} className={cn("mt-2 list-disc space-y-1 pl-5 marker:text-current/60 first:mt-0", className?.includes("contains-task-list") && "list-none pl-0", className)} />,
  ol: ({ node: _node, className, ...props }) => <ol {...props} className={cn("mt-2 list-decimal space-y-1 pl-5 marker:font-bold first:mt-0", className)} />,
  li: ({ node: _node, className, ...props }) => <li {...props} className={cn("leading-relaxed [&>p]:mt-0", className?.includes("task-list-item") && "list-none [&>input]:mr-1.5 [&>input]:align-middle", className)} />,
  strong: ({ node: _node, className, ...props }) => <strong {...props} className={cn("font-black", className)} />,
  em: ({ node: _node, className, ...props }) => <em {...props} className={cn("italic", className)} />,
  del: ({ node: _node, className, ...props }) => <del {...props} className={cn("line-through opacity-70", className)} />,
  blockquote: ({ node: _node, className, ...props }) => <blockquote {...props} className={cn("mt-3 border-l-2 border-current/30 pl-3 italic text-current/80 first:mt-0 [&>p]:mt-0", className)} />,
  a: ({ node: _node, className, href, children, ...props }) => {
    const external = Boolean(href && /^(?:https?:)?\/\//i.test(href));
    return <a {...props} href={href} {...(external ? { target: "_blank", rel: "noreferrer noopener" } : {})} className={cn("font-bold underline decoration-sticker-purple decoration-2 underline-offset-4 hover:bg-sticker-purple hover:text-sticker-ink", className)}>{children}</a>;
  },
  code: ({ node: _node, className, ...props }) => <code {...props} className={cn("rounded bg-current/10 px-1 py-0.5 font-mono text-[0.9em]", className)} />,
  pre: ({ node: _node, className, ...props }) => <pre {...props} className={cn("mt-3 overflow-x-auto rounded-xl border-2 border-current/20 bg-current/5 p-3 text-xs leading-relaxed first:mt-0 [&>code]:bg-transparent [&>code]:p-0 [&>code]:text-[0.85rem]", className)} />,
  hr: ({ node: _node, className, ...props }) => <hr {...props} className={cn("my-4 border-current/20", className)} />,
  table: ({ node: _node, className, ...props }) => <div className="mt-3 max-w-full overflow-x-auto first:mt-0"><table {...props} className={cn("w-full min-w-max border-collapse text-left text-sm", className)} /></div>,
  th: ({ node: _node, className, ...props }) => <th {...props} className={cn("border-b-2 border-current/30 px-2 py-1 font-black", className)} />,
  td: ({ node: _node, className, ...props }) => <td {...props} className={cn("border-b border-current/15 px-2 py-1 align-top", className)} />,
  img: ({ node: _node, className, ...props }) => <img {...props} loading="lazy" className={cn("my-2 max-h-80 w-auto max-w-full rounded-lg border-2 border-current/20 object-contain", className)} />,
  input: ({ node: _node, className, ...props }) => <input {...props} className={cn("mr-1 align-middle accent-sticker-purple", className)} />,
};

/**
 * The rendered markdown tree is kept separate from the highlight prop so a
 * moving spoken-word range updates the CSS highlight without re-parsing the
 * markdown on every word.
 */
const MarkdownBody = memo(function MarkdownBody({ text }: { text: string }) {
  return <Markdown remarkPlugins={REMARK_PLUGINS} components={MARKDOWN_COMPONENTS}>{text}</Markdown>;
});

export const MarkdownText = memo(function MarkdownText({ value, className, fallback, highlight }: {
  value: string | null | undefined;
  className?: string | undefined;
  fallback?: ReactNode;
  /** Highlights a plain-text range without changing the rendered markup. */
  highlight?: { text: string; range: TextHighlightRange | null } | undefined;
}) {
  const text = normalizeInlineListMarkers(stripOuterMarkdownFence(value?.trim() ?? ""));
  const rootRef = useRef<HTMLDivElement>(null);
  const highlightOwner = useId();
  const highlightText = highlight?.text;
  const rangeStart = highlight?.range?.start ?? -1;
  const rangeEnd = highlight?.range?.end ?? -1;

  useEffect(() => {
    const root = rootRef.current;
    if (!root || !highlightText || rangeStart < 0 || rangeEnd <= rangeStart) {
      clearCssHighlight(highlightOwner);
      return;
    }
    applyCssHighlight(highlightOwner, root, highlightText, { start: rangeStart, end: rangeEnd });
  }, [highlightOwner, highlightText, rangeStart, rangeEnd, text]);

  useEffect(() => () => clearCssHighlight(highlightOwner), [highlightOwner]);

  if (!text) return fallback == null ? null : <div className={cn("break-words", className)}>{fallback}</div>;
  return <div ref={rootRef} data-markdown className={cn("break-words", className)}><MarkdownBody text={text} /></div>;
});
