import { EnvelopeSimple, LinkSimple, Printer } from "@phosphor-icons/react";
import { toast } from "sonner";

/**
 * The small share line under an article byline. It stays client-side: a copy
 * of the current URL, a mail draft, and the browser's print dialog, which the
 * Broadsheet print stylesheet already turns into a clean page.
 */
export function ArticleShare({ title }: { title: string }) {
  const copyLink = async () => {
    try {
      if (!navigator.clipboard) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(window.location.href);
      toast.success("Link copied.");
    } catch {
      toast.error("Couldn't copy the link.");
    }
  };
  const mailto = `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(window.location.href)}`;
  return <div className="broadsheet-share">
    <button type="button" onClick={copyLink}><LinkSimple weight="regular" aria-hidden /> Copy link</button>
    <a href={mailto}><EnvelopeSimple weight="regular" aria-hidden /> Email</a>
    <button type="button" onClick={() => window.print()}><Printer weight="regular" aria-hidden /> Print</button>
  </div>;
}
