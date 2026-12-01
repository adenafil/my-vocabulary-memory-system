import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { listSessions } from "@/features/sessions/session-api";
import { listTermStats } from "@/features/terms/term-api";
import { markdownToPlainText } from "@/lib/markdown";
import { todayInAppTimeZone } from "@/lib/utils";
import type { CaptureSession, TermStat } from "@/types/api";

const RAIL_MEDIA = "(min-width: 1280px)";

/**
 * The story rail only exists at 1280px and up. Pages still render its markup
 * below that breakpoint so the same links remain reachable inline, but the
 * extra edition queries should wait until the rail is actually on screen.
 */
function useRailVisible() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia(RAIL_MEDIA);
    const update = () => setVisible(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return visible;
}

function glossFor(term: TermStat) {
  return markdownToPlainText(term.latestEncounter?.meaningInContext || term.latestEncounter?.note || "")
    || `${term.encounterCount} ${term.encounterCount === 1 ? "encounter" : "encounters"} in the archive.`;
}

/**
 * The rail's edition furniture: the day's word and the five stories the desk
 * has captured most. Both queries are shared with the front page cache and
 * stay fresh for five minutes, so moving between stories is cheap.
 */
export function useBroadsheetRailData(excludeSessionId?: string): {
  dailyTerm: TermStat | null;
  dailyGloss: string;
  mostCaptured: CaptureSession[];
} {
  const visible = useRailVisible();
  // The edition is the WIB calendar day, matching the API's activity day and
  // the front page's word-of-the-day cache key.
  const editionKey = todayInAppTimeZone();
  const wordOfDay = useQuery({
    queryKey: ["word-of-the-day", editionKey],
    queryFn: () => listTermStats({ sort: "random", limit: 1, seed: editionKey }),
    staleTime: 60 * 60 * 1000,
    retry: false,
    enabled: visible,
  });
  const sessions = useQuery({
    queryKey: ["sessions", "rail", editionKey],
    queryFn: () => listSessions({ limit: 40 }),
    staleTime: 5 * 60 * 1000,
    retry: false,
    enabled: visible,
  });
  const dailyTerm = wordOfDay.data?.terms[0] ?? null;
  const mostCaptured = [...(sessions.data?.sessions ?? [])]
    .filter(session => session.id !== excludeSessionId && (session.captureCount ?? 0) > 0)
    .sort((left, right) => (right.captureCount ?? 0) - (left.captureCount ?? 0))
    .slice(0, 5);
  return { dailyTerm, dailyGloss: dailyTerm ? glossFor(dailyTerm) : "", mostCaptured };
}
