import { BookOpenText, ChartBar, Eye, Moon, Question, SignOut, Stack, Sun, Tray } from "@phosphor-icons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { InstallButton } from "@/features/pwa/install-button";
import { OfflineBanner } from "@/features/pwa/offline-banner";
import { ShortcutHelpDialog } from "@/features/shortcuts/shortcut-help-dialog";
import { useGlobalShortcuts } from "@/features/shortcuts/use-global-shortcuts";
import { logout } from "@/features/auth/auth";
import { useTheme } from "@/features/theme/theme-provider";
import { api } from "@/lib/api-client";

export function AppShell() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { theme, toggleTheme } = useTheme();
  const preferences = useQuery({ queryKey: ["preferences"], queryFn: () => api<{ defaultWorkspace: "sessions" | "inbox" }>("/api/v1/me/preferences") });
  const [helpOpen, setHelpOpen] = useState(false);
  const openHelp = useCallback(() => setHelpOpen(true), []);
  const closeHelp = useCallback(() => setHelpOpen(false), []);
  useGlobalShortcuts({ helpOpen, onOpenHelp: openHelp, onCloseHelp: closeHelp });
  const preferenceMutation = useMutation({ mutationFn: (defaultWorkspace: "sessions" | "inbox") => api<{ defaultWorkspace: "sessions" | "inbox" }>("/api/v1/me/preferences", { method: "PATCH", body: JSON.stringify({ defaultWorkspace }) }), onSuccess: data => queryClient.setQueryData(["preferences"], data) });
  const logoutMutation = useMutation({
    mutationFn: logout,
    onSuccess: async () => {
      queryClient.clear();
      await navigate("/login", { replace: true });
    },
    onError: () => toast.error("Could not end the session."),
  });

  const destinations = [
    { to: "/sessions", label: "Sessions", Icon: Stack },
    { to: "/inbox", label: "Inbox", Icon: Tray },
    { to: "/terms", label: "Terms", Icon: BookOpenText },
    { to: "/review", label: "Review", Icon: Eye },
    { to: "/stats", label: "Stats", Icon: ChartBar },
  ] as const;
  const isMomentRoute = pathname === "/moments" || pathname === "/explore";
  return <div className={`paper-grid w-full min-w-0 overflow-x-clip ${isMomentRoute ? "flex h-dvh flex-col overflow-hidden" : "min-h-dvh"}`}>
    <header className={`sticky top-0 z-30 w-full border-b-2 border-ink bg-background ${isMomentRoute ? "hidden md:block" : ""}`}>
      <div className="relative flex h-16 items-center justify-between px-4 md:h-[70px] md:px-8">
        <Link to="/" className="group flex items-center gap-2.5 text-lg font-bold tracking-[-0.03em]" aria-label="Wordkeep home">
          <img src="/icons/wordkeep-mark.svg" alt="" className="size-9 transition-transform group-active:scale-95" />
          <span className="hidden min-[360px]:inline">Wordkeep</span>
        </Link>
        <nav aria-label="Workspace" className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-1 border-2 border-ink bg-background p-1 md:flex">{destinations.map(destination => <NavLink key={destination.to} to={destination.to} className={({ isActive }) => `flex min-h-9 items-center px-3 py-1.5 text-xs font-black uppercase tracking-wider ${isActive ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}>{destination.label}</NavLink>)}</nav>
        <div className="flex items-center gap-1 sm:gap-2">
          <button type="button" className="mr-2 hidden font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground lg:inline" onClick={() => preferenceMutation.mutate(preferences.data?.defaultWorkspace === "inbox" ? "sessions" : "inbox")} title="Change the page opened after login">Default: {preferences.data?.defaultWorkspace ?? "sessions"}</button>
          <Button variant="ghost" size="icon" onClick={openHelp} aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)"><Question weight="bold" /></Button>
          <InstallButton />
          <Button variant="ghost" size="icon" onClick={toggleTheme} aria-label={`Use ${theme === "dark" ? "light" : "dark"} theme`}>
            {theme === "dark" ? <Sun weight="bold" /> : <Moon weight="bold" />}
          </Button>
          <Button variant="ghost" size="icon" onClick={() => logoutMutation.mutate()} disabled={logoutMutation.isPending} aria-label="Log out"><SignOut weight="bold" /></Button>
        </div>
      </div>
    </header>
    <OfflineBanner />
    <div className={isMomentRoute ? "min-h-0 min-w-0 flex-1 overflow-hidden" : "pb-[calc(84px_+_env(safe-area-inset-bottom))] md:pb-0"}>
      <Outlet />
    </div>
    <nav aria-label="Workspace" className={`${isMomentRoute ? "relative shrink-0" : "fixed inset-x-0 bottom-0 z-30 md:hidden"} border-t-2 border-ink bg-background md:hidden`} style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
      <div className="grid grid-cols-5 gap-1 p-2">{destinations.map(destination => <NavLink key={destination.to} to={destination.to} aria-label={destination.label} title={destination.label} className={({ isActive }) => `flex min-h-12 flex-col items-center justify-center gap-0.5 px-0.5 py-1 ${isActive ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}>{({ isActive }) => <><destination.Icon size={22} weight="bold" aria-hidden /><span className={isActive ? "text-[10px] font-black uppercase leading-none tracking-wider" : "sr-only"}>{destination.label}</span></>}</NavLink>)}</div>
    </nav>
    <ShortcutHelpDialog open={helpOpen} onOpenChange={setHelpOpen} />
  </div>;
}
