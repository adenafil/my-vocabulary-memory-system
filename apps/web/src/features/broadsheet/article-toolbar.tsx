import { BookmarkSimple, ClockCounterClockwise, DotsThree, Headphones, Pause, Printer, ShareNetwork } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Link, type To } from "react-router";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useIsStandalone } from "@/features/pwa/standalone";
import { useReadAloud } from "@/features/speech/use-read-aloud";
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
export function ArticleToolbar({ title, listenText, pinned, pinPending, onTogglePin, reviewHref }: ArticleToolbarProps) {
  const pattern = useMobileArticlePattern();
  const standalone = useIsStandalone();
  const [visible, setVisible] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const toolbarRef = useRef<HTMLElement>(null);
  const { scale, setScale } = useReadingScale();
  const { supported, status, play, pause, resume } = useReadAloud(listenText);
  const listenMinutes = estimateReadingMinutes(listenText, DEFAULT_SPEECH_WORDS_PER_MINUTE);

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
        <BookmarkSimple weight={pinned ? "fill" : "regular"} aria-hidden />
        <span>{pinned ? "Saved" : "Save"}</span>
      </button>}
      <button type="button" onClick={() => void share()}>
        <ShareNetwork weight="regular" aria-hidden />
        <span>Share</span>
      </button>
      {supported && <button type="button" data-listen onClick={listen} aria-label={status === "playing" ? "Pause reading" : "Listen to this article"}>
        {status === "playing" ? <Pause weight="fill" aria-hidden /> : <Headphones weight="regular" aria-hidden />}
        <span>{status === "playing" ? "Pause" : listenMinutes > 0 ? `${listenMinutes} min` : "Listen"}</span>
      </button>}
      <button type="button" onClick={() => setMoreOpen(true)}>
        <DotsThree weight="regular" aria-hidden />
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
          {reviewHref && <Link to={reviewHref} className="broadsheet-footer-action" onClick={() => setMoreOpen(false)}><ClockCounterClockwise weight="regular" aria-hidden /> Review this story</Link>}
          <button type="button" className="broadsheet-footer-action" onClick={printEdition}><Printer weight="regular" aria-hidden /> Print edition</button>
          <Link to="/settings?tab=appearance" className="broadsheet-footer-action" onClick={() => setMoreOpen(false)}>Appearance</Link>
        </SheetFooter>
      </SheetContent>}
    </Sheet>
  </>;
}
