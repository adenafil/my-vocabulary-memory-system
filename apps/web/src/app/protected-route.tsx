import { useQuery } from "@tanstack/react-query";
import { Navigate, Outlet, useLocation } from "react-router";
import { Skeleton } from "@/components/ui/skeleton";
import { sessionQuery } from "@/features/auth/auth";
import { ApiError } from "@/lib/api-client";

export function ProtectedRoute() {
  const location = useLocation();
  const session = useQuery(sessionQuery);
  if (session.isPending) return <div className="grid min-h-dvh place-items-center bg-background"><div className="w-64 space-y-4"><Skeleton className="h-12 w-full" /><Skeleton className="h-4 w-4/5" /></div></div>;
  if (session.error instanceof ApiError && session.error.status === 401) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (session.isError) throw session.error;
  return <Outlet />;
}
