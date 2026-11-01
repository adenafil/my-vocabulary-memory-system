import { BookOpenText, ChartBar, Eye, Key, Palette, Question, SignOut, Stack, Tray, UserCircle } from "@phosphor-icons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { BrandTile } from "@/components/brand/sakura-mark";
import { SakuraAtmosphere } from "@/components/brand/sakura-atmosphere";
import { InstallButton } from "@/features/pwa/install-button";
import { InstallBanner } from "@/features/pwa/install-banner";
import { OfflineBanner } from "@/features/pwa/offline-banner";
import { ApiKeysDialog } from "@/features/api-keys/api-keys-dialog";
import { ShortcutHelpDialog } from "@/features/shortcuts/shortcut-help-dialog";
import { useGlobalShortcuts } from "@/features/shortcuts/use-global-shortcuts";
import { VoicePicker } from "@/features/speech/voice-picker";
import { logout } from "@/features/auth/auth";
import { ReviewCardsMenu } from "@/features/notifications/review-cards-menu";
import { unsubscribeCurrentDevice } from "@/features/notifications/push-client";
import { AppearanceDialog } from "@/features/theme/appearance-dialog";
import { api } from "@/lib/api-client";
import type { DefaultWorkspace, UserPreferences } from "@/types/api";
import { ChromeVisibilityProvider, useChromeHidden } from "./chrome-visibility";
import { CaptureSelectionModeProvider, useCaptureSelectionMode } from "./capture-selection-mode";
import { ScrollProgress } from "./scroll-progress";

/**
 * The provider owns the single chrome visibility subscription. The frame only
 * reads it, so route-level chrome (the capture stage) can share the same state
 * without attaching another scroll listener.
 */
export function AppShell() {
  const { pathname } = useLocation();
  const isMomentRoute = pathname === "/moments" || pathname === "/explore";
  return <ChromeVisibilityProvider enabled={!isMomentRoute}><CaptureSelectionModeProvider><AppShellFrame isMomentRoute={isMomentRoute} /></CaptureSelectionModeProvider></ChromeVisibilityProvider>;
}

function AppShellFrame({ isMomentRoute }: { isMomentRoute: boolean }) {
  const chromeHidden = useChromeHidden();
  const captureSelection = useCaptureSelectionMode();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const preferences = useQuery({ queryKey: ["preferences"], queryFn: () => api<UserPreferences>("/api/v1/me/preferences") });
  const [helpOpen, setHelpOpen] = useState(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [apiKeysOpen, setApiKeysOpen] = useState(false);
  const openHelp = useCallback(() => setHelpOpen(true), []);
  const closeHelp = useCallback(() => setHelpOpen(false), []);
  useGlobalShortcuts({ helpOpen, onOpenHelp: openHelp, onCloseHelp: closeHelp });
  const preferenceMutation = useMutation({ mutationFn: (defaultWorkspace: DefaultWorkspace) => api<UserPreferences>("/api/v1/me/preferences", { method: "PATCH", body: JSON.stringify({ defaultWorkspace }) }), onSuccess: data => queryClient.setQueryData(["preferences"], data), onError: () => toast.error("Could not change the start page.") });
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
    { workspace: "sessions", to: "/sessions", label: "Sessions", Icon: Stack },
    { workspace: "inbox", to: "/inbox", label: "Inbox", Icon: Tray },
    { workspace: "terms", to: "/terms", label: "Terms", Icon: BookOpenText },
    { workspace: "review", to: "/review", label: "Review", Icon: Eye },
    { workspace: "stats", to: "/stats", label: "Stats", Icon: ChartBar },
  ] as const;
  const defaultWorkspace = preferences.data?.defaultWorkspace ?? "sessions";
  const bottomNav = <div className="app-bottom-nav grid grid-cols-5 gap-1 rounded-[22px] border-2 border-ink bg-card p-1.5 shadow-hard-lg">{destinations.map(destination => <NavLink key={destination.to} to={destination.to} aria-label={destination.label} title={destination.label} className={({ isActive }) => `flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-2xl border-2 px-0.5 py-1 transition-transform ${isActive ? "border-sticker-ink bg-primary text-sticker-ink shadow-hard-sm" : "border-transparent text-muted-foreground hover:bg-secondary"}`}>{({ isActive }) => <><destination.Icon size={22} weight={isActive ? "fill" : "bold"} aria-hidden /><span className="text-[9px] font-black uppercase leading-none tracking-wider">{destination.label}</span></>}</NavLink>)}</div>;
  return <div data-chrome-hidden={chromeHidden} className={`paper-grid relative isolate w-full min-w-0 overflow-x-clip ${isMomentRoute ? "flex h-dvh flex-col overflow-hidden" : "min-h-dvh"}`}>
    <SakuraAtmosphere />
    <header data-hidden={chromeHidden} className={`app-header sticky top-0 z-30 w-full border-b border-border bg-background ${isMomentRoute ? "hidden md:block" : ""}`}>
      <div className="mx-auto flex h-14 w-full max-w-[1500px] items-center gap-2 px-4 sm:px-6 md:h-16 md:gap-3 md:px-8">
        <Link to="/" className="group flex min-w-0 shrink-0 items-center gap-2.5" aria-label="Wordkeep home">
          <span className="app-mark grid size-9 shrink-0 place-items-center overflow-hidden rounded-xl border border-ink bg-ink transition-transform group-active:scale-95 md:size-10">
            <BrandTile className="size-full" />
          </span>
          <span className="hidden min-w-0 flex-col leading-none min-[380px]:flex">
            <span className="wordmark truncate text-[17px] font-black tracking-[-0.03em] md:text-lg">Wordkeep</span>
            <span className="mt-1 hidden truncate text-[11px] font-medium leading-none text-muted-foreground lg:block">Your words, your pace.</span>
          </span>
        </Link>
        <nav aria-label="Workspace" className="app-nav ml-auto hidden items-center gap-0.5 md:flex">{destinations.map(destination => <NavLink key={destination.to} to={destination.to} className={({ isActive }) => `flex h-9 items-center rounded-lg px-2 font-heading text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50 lg:px-3 lg:text-sm ${isActive ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-secondary/70 hover:text-foreground"}`}>{destination.label}</NavLink>)}</nav>
        <div className="ml-auto flex items-center gap-0.5 sm:gap-1 md:ml-0">
          <VoicePicker />
          <Button variant="ghost" size="icon" className="app-action hidden md:inline-flex" onClick={openHelp} aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)"><Question weight="bold" /></Button>
          <Button variant="ghost" size="icon" className="app-action" onClick={() => setAppearanceOpen(true)} aria-label="Appearance" title="Appearance"><Palette weight="bold" /></Button>
          <InstallButton />
          <ReviewCardsMenu />
          <Popover open={accountOpen} onOpenChange={setAccountOpen}>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="icon" className="app-action" aria-label="Account and preferences" title="Account and preferences"><UserCircle weight="bold" /></Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-[min(17rem,calc(100vw-2rem))] p-2">
              <div className="px-2 pb-2 pt-1">
                <p className="text-xs font-semibold text-muted-foreground">Start page</p>
                <div role="group" aria-label="Start page" className="mt-2 grid grid-cols-2 gap-1.5">
                  {destinations.map(destination => {
                    const active = defaultWorkspace === destination.workspace;
                    return <button key={destination.workspace} type="button" aria-pressed={active} disabled={preferenceMutation.isPending} onClick={() => { if (!active) preferenceMutation.mutate(destination.workspace); }} className={`flex min-h-9 items-center justify-center rounded-lg border px-2 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50 disabled:opacity-60 ${active ? "border-transparent bg-primary text-primary-foreground" : "border-border bg-card text-foreground hover:bg-secondary"}`}>{destination.label}</button>;
                  })}
                </div>
                <p className="mt-2 text-xs leading-snug text-muted-foreground">The page opened when you visit Wordkeep.</p>
              </div>
              <div className="border-t border-border pt-1">
                <button type="button" onClick={() => { setAccountOpen(false); setApiKeysOpen(true); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm font-semibold text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50"><Key weight="bold" aria-hidden className="size-4 shrink-0" />Termux API keys</button>
                <button type="button" onClick={() => logoutMutation.mutate()} disabled={logoutMutation.isPending} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm font-semibold text-destructive transition-colors hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50 disabled:opacity-60"><SignOut weight="bold" aria-hidden className="size-4 shrink-0" />{logoutMutation.isPending ? "Signing out…" : "Log out"}</button>
              </div>
            </PopoverContent>
          </Popover>
        </div>
      </div>
      <ScrollProgress />
    </header>
    <OfflineBanner />
    <InstallBanner />
    <div className={isMomentRoute ? "relative z-10 min-h-0 min-w-0 flex-1 overflow-hidden" : "relative z-10 pb-[calc(120px_+_env(safe-area-inset-bottom))] md:pb-0"}>
      <Outlet />
    </div>
    <nav aria-label="Workspace" data-hidden={chromeHidden} data-selection-hidden={captureSelection.active ? "true" : "false"} inert={captureSelection.active ? true : undefined} aria-hidden={captureSelection.active || undefined} className={`${isMomentRoute ? "relative shrink-0 px-3 pt-2 pb-[calc(12px_+_env(safe-area-inset-bottom))]" : "app-bottom-bar fixed inset-x-3 bottom-[calc(12px_+_env(safe-area-inset-bottom))] z-30"} md:hidden`}>{bottomNav}</nav>
    <ShortcutHelpDialog open={helpOpen} onOpenChange={setHelpOpen} />
    <AppearanceDialog open={appearanceOpen} onOpenChange={setAppearanceOpen} />
    <ApiKeysDialog open={apiKeysOpen} onOpenChange={setApiKeysOpen} />
  </div>;
}
