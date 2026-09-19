import { BookOpenText, Moon, SignOut, Sun } from "@phosphor-icons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, NavLink, Outlet, useNavigate } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { logout } from "@/features/auth/auth";
import { useTheme } from "@/features/theme/theme-provider";
import { api } from "@/lib/api-client";

export function AppShell() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { theme, toggleTheme } = useTheme();
  const preferences = useQuery({ queryKey: ["preferences"], queryFn: () => api<{ defaultWorkspace: "sessions" | "inbox" }>("/api/v1/me/preferences") });
  const preferenceMutation = useMutation({ mutationFn: (defaultWorkspace: "sessions" | "inbox") => api<{ defaultWorkspace: "sessions" | "inbox" }>("/api/v1/me/preferences", { method: "PATCH", body: JSON.stringify({ defaultWorkspace }) }), onSuccess: data => queryClient.setQueryData(["preferences"], data) });
  const logoutMutation = useMutation({
    mutationFn: logout,
    onSuccess: async () => {
      queryClient.clear();
      await navigate("/login", { replace: true });
    },
    onError: () => toast.error("Could not end the session."),
  });

  return <div className="min-h-dvh">
    <header className="sticky top-0 z-30 flex h-[70px] items-center justify-between border-b-2 border-ink bg-background px-4 md:px-8">
      <Link to="/" className="group flex items-center gap-3 font-black tracking-[-0.035em]" aria-label="Wordkeep home">
        <span className="grid size-9 place-items-center border-2 border-ink bg-primary text-primary-foreground shadow-hard-sm transition-transform group-active:translate-x-0.5 group-active:translate-y-0.5 group-active:shadow-none"><BookOpenText size={20} weight="fill" /></span>
        <span className="text-lg">WORDKEEP</span>
      </Link>
      <nav className="absolute left-1/2 flex -translate-x-1/2 items-center gap-1 border-2 border-ink bg-background p-1"><NavLink to="/sessions" className={({ isActive }) => `px-3 py-1.5 text-xs font-black uppercase tracking-wider ${isActive ? "bg-ink text-background" : "hover:bg-muted"}`}>Sessions</NavLink><NavLink to="/inbox" className={({ isActive }) => `px-3 py-1.5 text-xs font-black uppercase tracking-wider ${isActive ? "bg-ink text-background" : "hover:bg-muted"}`}>Inbox</NavLink></nav>
      <div className="flex items-center gap-2">
        <button type="button" className="mr-2 hidden font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground lg:inline" onClick={() => preferenceMutation.mutate(preferences.data?.defaultWorkspace === "inbox" ? "sessions" : "inbox")} title="Change the page opened after login">Default: {preferences.data?.defaultWorkspace ?? "sessions"}</button>
        <Button variant="ghost" size="icon" onClick={toggleTheme} aria-label={`Use ${theme === "dark" ? "light" : "dark"} theme`}>
          {theme === "dark" ? <Sun weight="bold" /> : <Moon weight="bold" />}
        </Button>
        <Button variant="ghost" size="icon" onClick={() => logoutMutation.mutate()} disabled={logoutMutation.isPending} aria-label="Log out"><SignOut weight="bold" /></Button>
      </div>
    </header>
    <Outlet />
  </div>;
}
