import { Bookmark, RotateCcwClock, Ellipsis, Headphones, LoaderCircle, Pause, Play, Printer, Share2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Link, type To } from "react-router";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useIsStandalone } from "@/features/pwa/standalone";
import { useReadAloudPassage } from "@/features/speech/read-aloud-passage";
import { useReadAloud, type ReadAloudController } from "@/features/speech/use-read-aloud";
import { DEFAULT_SPEECH_WORDS_PER_MINUTE, estimateReadingMinutes } from "@/lib/reading-time";
import { toast } from "sonner";
import { useMobileArticlePattern } from "./mobile-article-pattern";
import { READING_SCALES, useReadingScale, type ReadingScale } from "./reading-scale";

const SECTIONS = [
  { to: "/sessions", label: "Sessions" },
  { to: "/inbox", label: "The Inbox" },
  { to: "/terms", label: "The Lexicon" },
  { to: "/review", label: "The Review Desk" },
  { to: "/stats", label: "The Almanac" },
] as const;

const SCALE_LABELS: Record<ReadingScale, string> = {
  small: "Small",
  standard: "Standard",
  large: "Large",
};

type ArticleToolbarProps = {
  title: string;
  listenText: string;
  pinned?: boolean;
  pinPending?: boolean;
  onTogglePin?: () => void;
  reviewHref?: To;
};

/**
 * The installed app's phone-sized story toolbar. It waits until the byline has
 * scrolled out of the way, then keeps Save, Share, Listen, and More within
 * thumb reach. Mobile web keeps the bottom tabs; installed-app readers can
 * restore them in Settings.
 */
export function ArticleToolbar(props: ArticleToolbarProps) {
  const passage = useReadAloudPassage();
  if (passage) return <ArticleToolbarContent {...props} reader={passage} />;
  return <StandaloneArticleToolbar {...props} />;
}

function StandaloneArticleToolbar(props: ArticleToolbarProps) {
  const reader = useReadAloud(props.listenText);
  return <ArticleToolbarContent {...props} reader={reader} />;
}

function ArticleToolbarContent({ title, listenText, pinned, pinPending, onTogglePin, reviewHref, reader }: ArticleToolbarProps & { reader: ReadAloudController }) {
  const pattern = useMobileArticlePattern();
  const standalone = useIsStandalone();
  const [visible, setVisible] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const toolbarRef = useRef<HTMLElement>(null);
  const { scale, setScale } = useReadingScale();
  const { supported, status, starting, play, pause, resume } = reader;
  const listenMinutes = estimateReadingMinutes(listenText, DEFAULT_SPEECH_WORDS_PER_MINUTE);
  const pending = status === "playing" && starting;

  useEffect(() => {
    const byline = document.getElementById("article-byline");
    if (!byline || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(entries => {
      const entry = entries[0];
      if (!entry) return;
      const nextVisible = !entry.isIntersecting && entry.boundingClientRect.top < 0;
      // Hiding a scroll-position-aware toolbar with display: none would drop
      // focus to <body>. Hand it to the article instead of losing the place.
      if (!nextVisible && toolbarRef.current?.contains(document.activeElement)) {
        document.getElementById("main-content")?.focus({ preventScroll: true });
      }
      setVisible(nextVisible);
    }, { threshold: 0 });
    observer.observe(byline);
    return () => observer.disconnect();
  }, []);

  if (!standalone || pattern === "tabs") return null;

  const share = async () => {
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ title, url: window.location.href });
        return;
      }
      if (!navigator.clipboard) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(window.location.href);
      toast.success("Link copied.");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      toast.error("Couldn't share the link.");
    }
  };

  const listen = () => {
    if (status === "playing") pause();
    else if (status === "paused") resume();
    else play();
  };

  const printEdition = () => {
    // Unmount the sheet before the print preview snapshots the page, otherwise
    // the open overlay becomes the first printed page.
    flushSync(() => setMoreOpen(false));
    window.print();
  };

  return <>
    <nav ref={toolbarRef} className="broadsheet-story-toolbar" aria-label="Article tools" data-visible={visible ? "true" : "false"}>
      {onTogglePin && <button type="button" onClick={onTogglePin} disabled={pinPending} aria-pressed={Boolean(pinned)}>
        <Bookmark fill={pinned ? "currentColor" : "none"} aria-hidden />
        <span>{pinned ? "Saved" : "Save"}</span>
      </button>}
      <button type="button" onClick={() => void share()}>
        <Share2 aria-hidden />
        <span>Share</span>
      </button>
      {supported && <button
        type="button"
        data-listen
        onClick={listen}
        aria-label={pending ? "Starting read aloud" : status === "playing" ? "Pause reading" : status === "paused" ? "Resume reading" : "Listen to this article"}
        aria-busy={pending || undefined}
        disabled={pending}
        data-starting={pending ? "true" : undefined}
      >
        {pending ? <LoaderCircle className="animate-spin" aria-hidden /> : status === "playing" ? <Pause fill="currentColor" aria-hidden /> : status === "paused" ? <Play fill="currentColor" aria-hidden /> : <Headphones aria-hidden />}
        <span>{pending ? "Starting…" : status === "playing" ? "Pause" : status === "paused" ? "Resume" : listenMinutes > 0 ? `${listenMinutes} min` : "Listen"}</span>
      </button>}
      <button type="button" onClick={() => setMoreOpen(true)}>
        <Ellipsis aria-hidden />
        <span>More</span>
      </button>
    </nav>

    <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
      {moreOpen && <SheetContent className="broadsheet-toolbar-sheet">
        <SheetHeader>
          <SheetTitle>Story options</SheetTitle>
          <SheetDescription>{title}</SheetDescription>
        </SheetHeader>
        <SheetBody className="space-y-7">
          <section aria-labelledby="reading-size-title">
            <h2 id="reading-size-title" className="broadsheet-kicker">Reading size</h2>
            <div className="broadsheet-reading-scale" role="group" aria-label="Reading size">
              {READING_SCALES.map(value => <button
                key={value}
                type="button"
                aria-pressed={scale === value}
                onClick={() => setScale(value)}
                className={scale === value ? "is-active" : undefined}
              >
                <span aria-hidden style={{ fontSize: value === "small" ? "1rem" : value === "large" ? "1.35rem" : "1.15rem" }}>Aa</span>
                {SCALE_LABELS[value]}
              </button>)}
            </div>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">Only changes story text, never the controls around it.</p>
          </section>
          <section aria-labelledby="story-sections-title">
            <h2 id="story-sections-title" className="broadsheet-kicker">Sections</h2>
            <ul className="broadsheet-toolbar-sections">
              {SECTIONS.map(section => <li key={section.to}><Link to={section.to} onClick={() => setMoreOpen(false)}>{section.label}</Link></li>)}
            </ul>
          </section>
        </SheetBody>
        <SheetFooter className="flex flex-wrap items-center gap-x-5 gap-y-2">
          {reviewHref && <Link to={reviewHref} className="broadsheet-footer-action" onClick={() => setMoreOpen(false)}><RotateCcwClock aria-hidden /> Review this story</Link>}
          <button type="button" className="broadsheet-footer-action" onClick={printEdition}><Printer aria-hidden /> Print edition</button>
          <Link to="/settings?tab=appearance" className="broadsheet-footer-action" onClick={() => setMoreOpen(false)}>Appearance</Link>
        </SheetFooter>
      </SheetContent>}
    </Sheet>
  </>;
}
