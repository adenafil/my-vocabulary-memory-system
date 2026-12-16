import { useQuery } from "@tanstack/react-query";
import { Navigate, Outlet, useLocation } from "react-router";
import { Button } from "@/components/ui/button";
import { IconSticker, Sticker, StickerLoader } from "@/components/ui/sticker";
import { TriangleExclamationPoint } from "lucide-react";
import { sessionQuery } from "@/features/auth/auth";
import { ApiError } from "@/lib/api-client";
import { isNetworkError } from "@/features/pwa/use-online-status";

export function ProtectedRoute() {
  const location = useLocation();
  const session = useQuery(sessionQuery);
  if (session.isPending) return <div className="grid min-h-dvh place-items-center bg-background"><StickerLoader /></div>;
  if (session.error instanceof ApiError && session.error.status === 401) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (session.error && isNetworkError(session.error)) {
    // Cold start without a connection: explain and offer a retry instead of
    // the generic error page. No protected details are shown here because
    // authentication has not been verified in this session.
    const deviceOffline = typeof navigator !== "undefined" && !navigator.onLine;
    return <main className="paper-grid grid min-h-dvh place-items-center p-6"><section className="album-card relative max-w-lg rounded-2xl border-2 border-ink bg-card p-8 shadow-hard-xl"><Sticker tone="pink" className="absolute -top-3.5 left-6">Connection paused</Sticker><IconSticker tone="yellow" size="lg"><TriangleExclamationPoint size={30} strokeWidth={2.25} /></IconSticker><h1 className="mt-5 text-4xl font-black tracking-[-0.04em]">You appear to be offline.</h1><p className="mt-4 leading-relaxed text-muted-foreground">{deviceOffline ? "Your device reports no connection, so your archive could not be opened." : "Wordkeep could not be reached, even though your device reports a connection."} Shares you already sent stay saved on this device and can be retried once you are back.</p><Button className="mt-8" disabled={session.isFetching} onClick={() => void session.refetch()}>{session.isFetching ? "Retrying…" : "Retry connection"}</Button></section></main>;
  }
  if (session.isError) throw session.error;
  return <Outlet />;
}
