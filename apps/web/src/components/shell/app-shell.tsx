import { BookOpenText, ChartBar, Eye, GearSix, MagnifyingGlass, Question, SignOut, Stack, Tray, UserCircle } from "@phosphor-icons/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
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
import { ShortcutHelpDialog } from "@/features/shortcuts/shortcut-help-dialog";
import { useGlobalShortcuts } from "@/features/shortcuts/use-global-shortcuts";
import { formatDate } from "@/lib/utils";
import { logout } from "@/features/auth/auth";
import { unsubscribeCurrentDevice } from "@/features/notifications/push-client";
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
  // The capture detail owns the whole viewport: no shell header or bottom bar,
  // so the stage can start at the safe-area edge and the page keeps focus.
  const isCaptureRoute = pathname.startsWith("/captures/");
  return <ChromeVisibilityProvider enabled={!isMomentRoute && !isCaptureRoute}><CaptureSelectionModeProvider><AppShellFrame isMomentRoute={isMomentRoute} immersive={isCaptureRoute} /></CaptureSelectionModeProvider></ChromeVisibilityProvider>;
}

/** The folio the browser's print footer should carry for a given route. */
function printFolio(pathname: string) {
  if (pathname === "/sessions") return "A1";
  if (pathname.startsWith("/sessions/")) return "A2";
  if (pathname === "/inbox") return "A3";
  if (pathname === "/terms") return "B1";
  if (pathname.startsWith("/terms/") && pathname.endsWith("/reviews")) return "B4";
  if (pathname.startsWith("/terms/")) return "B2";
  if (pathname.startsWith("/review")) return "B3";
  if (pathname === "/stats") return "C1";
  return "A1";
}

function AppShellFrame({ isMomentRoute, immersive }: { isMomentRoute: boolean; immersive: boolean }) {
  const { pathname } = useLocation();
  const chromeHidden = useChromeHidden();
  const captureSelection = useCaptureSelectionMode();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [helpOpen, setHelpOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const openHelp = useCallback(() => setHelpOpen(true), []);
  const closeHelp = useCallback(() => setHelpOpen(false), []);
  useGlobalShortcuts({ helpOpen, onOpenHelp: openHelp, onCloseHelp: closeHelp });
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
    { workspace: "sessions", to: "/sessions", label: "Sessions", folio: "A1", Icon: Stack },
    { workspace: "inbox", to: "/inbox", label: "Inbox", folio: "A3", Icon: Tray },
    { workspace: "terms", to: "/terms", label: "Terms", folio: "B1", Icon: BookOpenText },
    { workspace: "review", to: "/review", label: "Review", folio: "B3", Icon: Eye },
    { workspace: "stats", to: "/stats", label: "Stats", folio: "C1", Icon: ChartBar },
  ] as const;
  const bottomNav = <div className="app-bottom-nav grid grid-cols-5 gap-1 rounded-[22px] border-2 border-ink bg-card p-1.5 shadow-hard-lg">{destinations.map(destination => <NavLink key={destination.to} to={destination.to} aria-label={destination.label} title={destination.label} className={({ isActive }) => `flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-2xl border-2 px-0.5 py-1 transition-transform ${isActive ? "border-sticker-ink bg-primary text-sticker-ink shadow-hard-sm" : "border-transparent text-muted-foreground hover:bg-secondary"}`}>{({ isActive }) => <><destination.Icon size={22} weight={isActive ? "fill" : "bold"} aria-hidden /><span className="text-[0.6875rem] font-black uppercase leading-none tracking-wider">{destination.label}</span></>}</NavLink>)}</div>;
  return <div data-chrome-hidden={chromeHidden} data-immersive={immersive ? "true" : undefined} className={`paper-grid relative isolate w-full min-w-0 overflow-x-clip ${isMomentRoute ? "flex h-dvh flex-col overflow-hidden" : "min-h-dvh"} ${immersive ? "pt-[env(safe-area-inset-top)]" : ""}`}>
    <a href="#main-content" className="skip-link sr-only focus:not-sr-only focus:left-3 focus:top-3 focus:z-[100] focus:rounded-lg focus:border-2 focus:border-ink focus:bg-card focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:shadow-hard">Skip to content</a>
    <SakuraAtmosphere />
    {!immersive && <header data-hidden={chromeHidden} className={`app-header sticky top-0 z-30 w-full border-b border-border bg-background ${isMomentRoute ? "hidden md:block" : ""}`}>
      <div className="broadsheet-dateline" aria-hidden="true">
        <span>{formatDate(new Date().toISOString(), { dateStyle: "full" })}</span>
        <span className="broadsheet-tagline">All the words fit to print</span>
        <span className="broadsheet-edition">A1</span>
        <span className="broadsheet-late">Late Edition</span>
      </div>
      <div data-header-bar className="mx-auto flex h-14 w-full max-w-[1500px] items-center gap-2 px-4 sm:px-6 md:h-16 md:gap-3 md:px-8">
        <Link to="/" data-header-brand className="group flex min-w-0 shrink-0 items-center gap-2.5" aria-label="Wordkeep home">
          <span className="app-mark grid size-9 shrink-0 place-items-center overflow-hidden rounded-xl border border-ink bg-ink transition-transform group-active:scale-95 md:size-10">
            <BrandTile className="size-full" />
          </span>
          <span className="hidden min-w-0 flex-col leading-none min-[380px]:flex">
            <span className="wordmark truncate text-[1.0625rem] font-black tracking-[-0.03em] md:text-lg">Wordkeep</span>
            <span className="mt-1 hidden truncate text-[0.6875rem] font-medium leading-none text-muted-foreground lg:block">Your words, your pace.</span>
          </span>
        </Link>
        <nav aria-label="Workspace" className="app-nav ml-auto hidden items-center gap-0.5 md:flex">{destinations.map(destination => <NavLink key={destination.to} to={destination.to} className={({ isActive }) => `flex min-h-9 items-center rounded-lg px-2 font-heading text-[0.8125rem] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50 lg:px-3 lg:text-sm ${isActive ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-secondary/70 hover:text-foreground"}`}>{destination.label}</NavLink>)}</nav>
        <Link to="/sessions" className="broadsheet-today">Today’s Paper</Link>
        <div className="ml-auto flex items-center gap-0.5 sm:gap-1 md:ml-0">
          <Button asChild variant="ghost" size="icon" className="broadsheet-search" title="Search your archive">
            <Link to="/sessions" aria-label="Search your archive"><MagnifyingGlass weight="bold" /></Link>
          </Button>
          <Button variant="ghost" size="icon" className="app-action hidden md:inline-flex" onClick={openHelp} aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)"><Question weight="bold" /></Button>
          <InstallButton />
          <Popover open={accountOpen} onOpenChange={setAccountOpen}>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="icon" className="app-action" aria-label="Account" title="Account"><UserCircle weight="bold" /></Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-[min(15rem,calc(100vw-2rem))] p-2">
              <Link to="/settings" onClick={() => setAccountOpen(false)} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm font-semibold text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50"><GearSix weight="bold" aria-hidden className="size-4 shrink-0" />Settings</Link>
              <div className="mt-1 border-t border-border pt-1">
                <button type="button" onClick={() => logoutMutation.mutate()} disabled={logoutMutation.isPending} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm font-semibold text-destructive transition-colors hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50 disabled:opacity-60"><SignOut weight="bold" aria-hidden className="size-4 shrink-0" />{logoutMutation.isPending ? "Signing out…" : "Log out"}</button>
              </div>
            </PopoverContent>
          </Popover>
        </div>
      </div>
      <ScrollProgress />
    </header>}
    <div className={immersive ? "relative z-20" : undefined}>
      <OfflineBanner />
      <InstallBanner />
    </div>
    <div id="main-content" tabIndex={-1} className={isMomentRoute ? "relative z-10 min-h-0 min-w-0 flex-1 overflow-hidden outline-none" : immersive ? "relative z-10 min-w-0 outline-none" : "relative z-10 pb-[calc(120px_+_env(safe-area-inset-bottom))] outline-none md:pb-0"}>
      <Outlet />
    </div>
    {!immersive && !isMomentRoute && <footer className="broadsheet-footer">
      <div className="broadsheet-footer-inner">
        <div className="broadsheet-footer-brand">
          <Link to="/" className="wordmark">Wordkeep</Link>
          <p>A daily record of the words you meet.</p>
        </div>
        <nav aria-label="Footer" className="broadsheet-footer-nav">
          <div>
            <p className="broadsheet-kicker">Sections</p>
            <ul>{destinations.map(destination => <li key={destination.to}><Link to={destination.to}>{destination.label}</Link><span className="broadsheet-folio-mark" aria-hidden="true">{destination.folio}</span></li>)}</ul>
          </div>
          <div>
            <p className="broadsheet-kicker">The archive</p>
            <ul>
              <li><Link to="/terms">Lexicon</Link></li>
              <li><Link to="/moments">Moments</Link></li>
              <li><Link to="/settings">Settings</Link></li>
            </ul>
          </div>
          <div>
            <p className="broadsheet-kicker">The paper</p>
            <ul>
              <li><Link to="/sessions">Front page</Link></li>
              <li><Link to="/review">Review desk</Link></li>
              <li><button type="button" onClick={() => window.print()}>Print edition</button></li>
              <li><button type="button" onClick={openHelp}>Keyboard shortcuts</button></li>
            </ul>
          </div>
        </nav>
        <div className="broadsheet-footer-colophon">
          <p>Set in Newsreader, Libre Franklin, and IBM Plex Mono.</p>
          <p className="broadsheet-footer-folio">Vol. I · No. 1 · A1</p>
        </div>
        <div className="broadsheet-footer-legal">
          <p>© {new Date().getFullYear()} Wordkeep</p>
          <p>All the words fit to print.</p>
        </div>
      </div>
    </footer>}
    {!immersive && !isMomentRoute && <div className="broadsheet-print-footer" aria-hidden="true">
      <span>Wordkeep · Page {printFolio(pathname)}</span>
      <span>{typeof window === "undefined" ? pathname : window.location.href}</span>
    </div>}
    {!immersive && <nav aria-label="Workspace" data-hidden={chromeHidden} data-selection-hidden={captureSelection.active ? "true" : "false"} inert={captureSelection.active ? true : undefined} aria-hidden={captureSelection.active || undefined} className={`${isMomentRoute ? "relative shrink-0 px-3 pt-2 pb-[calc(12px_+_env(safe-area-inset-bottom))]" : "app-bottom-bar fixed inset-x-3 bottom-[calc(12px_+_env(safe-area-inset-bottom))] z-30"} md:hidden`}>{bottomNav}</nav>}
    <ShortcutHelpDialog open={helpOpen} onOpenChange={setHelpOpen} />
  </div>;
}
