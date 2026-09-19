import { api } from "@/lib/api-client";
import type { User } from "@/types/api";

export const sessionQuery = {
  queryKey: ["session"] as const,
  queryFn: () => api<{ user: User }>("/api/v1/auth/session"),
  staleTime: 60_000,
  retry: false,
};

export function login(input: { username: string; password: string }) {
  return api<{ user: User }>("/api/v1/auth/login", { method: "POST", body: JSON.stringify(input) });
}

export function logout() {
  return api<void>("/api/v1/auth/logout", { method: "POST" });
}
