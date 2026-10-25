import { useQuery } from "@tanstack/react-query";
import { Navigate } from "react-router";
import { api } from "@/lib/api-client";
import type { DefaultWorkspace, UserPreferences } from "@/types/api";

const startPagePaths: Record<DefaultWorkspace, string> = {
  sessions: "/sessions",
  inbox: "/inbox",
  terms: "/terms",
  review: "/review",
  stats: "/stats",
};

export function HomeRedirect() {
  const query = useQuery({ queryKey: ["preferences"], queryFn: () => api<UserPreferences>("/api/v1/me/preferences") });
  if (query.isPending) return null;
  return <Navigate to={(query.data ? startPagePaths[query.data.defaultWorkspace] : undefined) ?? "/sessions"} replace />;
}
