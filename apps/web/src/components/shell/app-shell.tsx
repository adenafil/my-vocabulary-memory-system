import { BookOpenText, ChartBar, Eye, Palette, Question, SignOut, Stack, Tray } from "@phosphor-icons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { WordsparkMark } from "@/components/brand/wordspark";
import { InstallButton } from "@/features/pwa/install-button";
import { OfflineBanner } from "@/features/pwa/offline-banner";
import { ShortcutHelpDialog } from "@/features/shortcuts/shortcut-help-dialog";
import { useGlobalShortcuts } from "@/features/shortcuts/use-global-shortcuts";
import { VoicePicker } from "@/features/speech/voice-picker";
import { logout } from "@/features/auth/auth";
import { unsubscribeCurrentDevice } from "@/features/notifications/push-client";
import { AppearanceDialog } from "@/features/theme/appearance-dialog";
import { api } from "@/lib/api-client";
import { ScrollProgress } from "./scroll-progress";

function sectionLabel(pathname: string) {
  if (pathname.startsWith("/sessions")) return "Sessions";
  if (pathname.startsWith("/inbox")) return "Inbox";
  if (pathname.startsWith("/moments") || pathname.startsWith("/explore")) return "Moments";
  if (pathname.startsWith("/terms")) return "Terms";
  if (pathname.startsWith("/stats")) return "Stats";
  if (pathname.startsWith("/review")) return "Review";
  if (pathname.startsWith("/captures")) return "Capture";
  if (pathname.startsWith("/share")) return "Share";
  return "Archive";
}

export function AppShell() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const preferences = useQuery({ queryKey: ["preferences"], queryFn: () => api<{ defaultWorkspace: "sessions" | "inbox" }>("/api/v1/me/preferences") });
  const [helpOpen, setHelpOpen] = useState(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const openHelp = useCallback(() => setHelpOpen(true), []);
  const closeHelp = useCallback(() => setHelpOpen(false), []);
  useGlobalShortcuts({ helpOpen, onOpenHelp: openHelp, onCloseHelp: closeHelp });
  const preferenceMutation = useMutation({ mutationFn: (defaultWorkspace: "sessions" | "inbox") => api<{ defaultWorkspace: "sessions" | "inbox" }>("/api/v1/me/preferences", { method: "PATCH", body: JSON.stringify({ defaultWorkspace }) }), onSuccess: data => queryClient.setQueryData(["preferences"], data) });
  const logoutMutation = useMutation({
    mutationFn: async () => {
      // Do this while the cookie still exists: review cards must not keep
      // arriving on a device that has signed out.
      await unsubscribeCurrentDevice().catch(() => undefined);
      return logout();
    },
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
  const bottomNav = <div className="app-bottom-nav grid grid-cols-5 gap-1 rounded-[22px] border-2 border-ink bg-card p-1.5 shadow-hard-lg">{destinations.map(destination => <NavLink key={destination.to} to={destination.to} aria-label={destination.label} title={destination.label} className={({ isActive }) => `flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-2xl border-2 px-0.5 py-1 transition-transform ${isActive ? "border-sticker-ink bg-primary text-sticker-ink shadow-hard-sm" : "border-transparent text-muted-foreground hover:bg-secondary"}`}>{({ isActive }) => <><destination.Icon size={22} weight={isActive ? "fill" : "bold"} aria-hidden /><span className="text-[9px] font-black uppercase leading-none tracking-wider">{destination.label}</span></>}</NavLink>)}</div>;
  return <div className={`paper-grid w-full min-w-0 overflow-x-clip ${isMomentRoute ? "flex h-dvh flex-col overflow-hidden" : "min-h-dvh"}`}>
    <header className={`app-header sticky top-0 z-30 w-full bg-background ${isMomentRoute ? "hidden md:block" : ""}`}>
      <div className="relative flex h-16 items-center justify-between gap-2 px-3 sm:px-4 md:h-[70px] md:px-8">
        <Link to="/" className="group flex min-w-0 items-center gap-2.5" aria-label="Wordkeep home">
          <span className="app-mark grid size-10 shrink-0 place-items-center overflow-hidden rounded-xl border-2 border-ink bg-ink shadow-hard-sm transition-transform group-active:scale-95">
            <WordsparkMark className="size-full text-primary" />
          </span>
          <span className="hidden min-w-0 flex-col leading-none min-[360px]:flex">
            <span className="wordmark truncate text-base font-black tracking-[-0.03em] md:text-lg">Wordkeep</span>
            <span className="section-chip mt-1 inline-flex w-fit items-center gap-1.5 rounded-full border-2 border-sticker-ink bg-sticker-lime px-2 py-px font-mono text-[9px] font-bold uppercase tracking-[0.12em] text-sticker-ink shadow-hard-sm">
              <span aria-hidden className="size-1.5 rounded-full bg-sticker-ink" />
              {sectionLabel(pathname)}
            </span>
          </span>
        </Link>
        <nav aria-label="Workspace" className="app-nav absolute left-1/2 hidden -translate-x-1/2 items-center gap-1 rounded-full border-2 border-ink bg-card p-1 shadow-hard-sm md:flex">{destinations.map(destination => <NavLink key={destination.to} to={destination.to} className={({ isActive }) => `flex min-h-9 items-center rounded-full border-2 px-3 py-1.5 text-xs font-black uppercase tracking-wider ${isActive ? "border-sticker-ink bg-primary text-sticker-ink shadow-hard-sm" : "border-transparent hover:bg-secondary"}`}>{destination.label}</NavLink>)}</nav>
        <div className="flex items-center gap-1 sm:gap-2">
          <button type="button" className="mr-1 hidden font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground lg:inline" onClick={() => preferenceMutation.mutate(preferences.data?.defaultWorkspace === "inbox" ? "sessions" : "inbox")} title="Change the page opened after login">Default: {preferences.data?.defaultWorkspace ?? "sessions"}</button>
          <VoicePicker />
          <Button variant="secondary" size="icon" className="app-action" onClick={openHelp} aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)"><Question weight="bold" /></Button>
          <InstallButton />
          <Button variant="secondary" size="icon" className="app-action" onClick={() => setAppearanceOpen(true)} aria-label="Appearance" title="Appearance"><Palette weight="bold" /></Button>
          <Button variant="pink" size="icon" className="app-action app-action-danger" onClick={() => logoutMutation.mutate()} disabled={logoutMutation.isPending} aria-label="Log out" title="Log out"><SignOut weight="bold" /></Button>
        </div>
      </div>
      <ScrollProgress />
    </header>
    <OfflineBanner />
    <div className={isMomentRoute ? "min-h-0 min-w-0 flex-1 overflow-hidden" : "pb-[calc(120px_+_env(safe-area-inset-bottom))] md:pb-0"}>
      <Outlet />
    </div>
    <nav aria-label="Workspace" className={`${isMomentRoute ? "relative shrink-0 px-3 pt-2 pb-[calc(12px_+_env(safe-area-inset-bottom))]" : "fixed inset-x-3 bottom-[calc(12px_+_env(safe-area-inset-bottom))] z-30"} md:hidden`}>{bottomNav}</nav>
    <ShortcutHelpDialog open={helpOpen} onOpenChange={setHelpOpen} />
    <AppearanceDialog open={appearanceOpen} onOpenChange={setAppearanceOpen} />
  </div>;
}
