import { useQuery } from "@tanstack/react-query";
import { Navigate, Outlet, useLocation } from "react-router";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { sessionQuery } from "@/features/auth/auth";
import { ApiError } from "@/lib/api-client";
import { isNetworkError } from "@/features/pwa/use-online-status";

export function ProtectedRoute() {
  const location = useLocation();
  const session = useQuery(sessionQuery);
  if (session.isPending) return <div className="grid min-h-dvh place-items-center bg-background"><div className="w-64 space-y-4"><Skeleton className="h-12 w-full" /><Skeleton className="h-4 w-4/5" /></div></div>;
  if (session.error instanceof ApiError && session.error.status === 401) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (session.error && isNetworkError(session.error)) {
    // Cold start without a connection: explain and offer a retry instead of
    // the generic error page. No protected details are shown here because
    // authentication has not been verified in this session.
    const deviceOffline = typeof navigator !== "undefined" && !navigator.onLine;
    return <main className="paper-grid grid min-h-dvh place-items-center p-6"><section className="max-w-lg border-2 border-ink bg-card p-8 shadow-hard-xl"><p className="font-mono text-xs font-bold uppercase tracking-[0.14em] text-primary">Connection paused</p><h1 className="mt-3 text-4xl font-black tracking-[-0.04em]">You appear to be offline.</h1><p className="mt-4 leading-relaxed text-muted-foreground">{deviceOffline ? "Your device reports no connection, so your archive could not be opened." : "Wordkeep could not be reached, even though your device reports a connection."} Screenshots you already shared stay saved on this device and can be retried once you are back.</p><Button className="mt-8" disabled={session.isFetching} onClick={() => void session.refetch()}>{session.isFetching ? "Retrying…" : "Retry connection"}</Button></section></main>;
  }
  if (session.isError) throw session.error;
  return <Outlet />;
}
