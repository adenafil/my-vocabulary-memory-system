import { useEffect } from "react";

const SITE_NAME = "Wordkeep";
const DEFAULT_TITLE = `${SITE_NAME} — your personal language archive`;

/**
 * Give every route a distinct document title so tabs, history entries, and
 * screen-reader page announcements can tell pages apart. Pass the page's
 * subject (for example a Session name) rather than the whole title.
 */
export function usePageTitle(title?: string | null) {
  useEffect(() => {
    const subject = title?.trim();
    document.title = subject ? `${subject} · ${SITE_NAME}` : DEFAULT_TITLE;
  }, [title]);
}
