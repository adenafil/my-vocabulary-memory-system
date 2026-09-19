import { useQuery } from "@tanstack/react-query";
import { Navigate } from "react-router";
import { api } from "@/lib/api-client";

export function HomeRedirect() {
  const query = useQuery({ queryKey: ["preferences"], queryFn: () => api<{ defaultWorkspace: "sessions" | "inbox" }>("/api/v1/me/preferences") });
  if (query.isPending) return null;
  return <Navigate to={query.data?.defaultWorkspace === "inbox" ? "/inbox" : "/sessions"} replace />;
}
