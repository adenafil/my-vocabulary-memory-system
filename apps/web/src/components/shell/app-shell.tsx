import { BookOpenText, ChartBar, Download, Eye, Settings, Search, Palette, CircleQuestionMark, LogOut, Layers, Inbox, CircleUserRound } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { BrandTile } from "@/components/brand/sakura-mark";
import { SakuraAtmosphere } from "@/components/brand/sakura-atmosphere";
import { useMobileArticlePattern } from "@/features/broadsheet/mobile-article-pattern";
import { InstallButton } from "@/features/pwa/install-button";
import { InstallBanner } from "@/features/pwa/install-banner";
import { useInstallPrompt } from "@/features/pwa/install-prompt";
import { useIsStandalone } from "@/features/pwa/standalone";
import { OfflineBanner } from "@/features/pwa/offline-banner";
import { ShortcutHelpDialog } from "@/features/shortcuts/shortcut-help-dialog";
import { useGlobalShortcuts } from "@/features/shortcuts/use-global-shortcuts";
import { useTheme } from "@/features/theme/theme-provider";
import { formatDate, formatEditionDate } from "@/lib/utils";
import { logout } from "@/features/auth/auth";
import { unsubscribeCurrentDevice } from "@/features/notifications/push-client";
import { ChromeVisibilityProvider, useChromeHidden } from "./chrome-visibility";
import { CaptureSelectionModeProvider, useCaptureSelectionMode } from "./capture-selection-mode";
import { CLAUDE_SIDEBAR_STORAGE_KEY, ClaudeDrawer, ClaudeMobileHeader, ClaudeSidebar, readClaudeSidebarCollapsed } from "./claude-sidebar";
import { ScrollProgress } from "./scroll-progress";

// The archive overlay is a Broadsheet/Claude destination, so its chunk
// should not sit in the first paint of the other skins.
const ArchiveSearchDialog = lazy(() => import("@/features/search/archive-search-dialog").then(module => ({ default: module.ArchiveSearchDialog })));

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
  const { skin } = useTheme();
  const mobileArticlePattern = useMobileArticlePattern();
  const standalone = useIsStandalone();
  const mobileArticleMode = standalone ? mobileArticlePattern : "tabs";
  const chromeHidden = useChromeHidden();
  const captureSelection = useCaptureSelectionMode();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { prompt: installPrompt, install } = useInstallPrompt();
  const [helpOpen, setHelpOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [claudeSidebarCollapsed, setClaudeSidebarCollapsed] = useState(readClaudeSidebarCollapsed);
  const [claudeDrawerOpen, setClaudeDrawerOpen] = useState(false);
  const [claudeExpandedQueues, setClaudeExpandedQueues] = useState<Set<string>>(() => new Set());
  // Queue expansion lives in the shell so collapsing the desktop rail or
  // remounting the mobile drawer keeps the open session groups in sync.
  const toggleClaudeQueues = useCallback((sessionId: string) => {
    setClaudeExpandedQueues(current => {
      const next = new Set(current);
      if (next.has(sessionId)) next.delete(sessionId);
      else next.add(sessionId);
      return next;
    });
  }, []);
  const expandClaudeQueues = useCallback((sessionId: string) => {
    setClaudeExpandedQueues(current => (current.has(sessionId) ? current : new Set(current).add(sessionId)));
  }, []);
  useEffect(() => {
    try {
      window.localStorage.setItem(CLAUDE_SIDEBAR_STORAGE_KEY, claudeSidebarCollapsed ? "collapsed" : "expanded");
    } catch {
      // Storage can be unavailable; the layout still works for this visit.
    }
  }, [claudeSidebarCollapsed]);
  const openHelp = useCallback(() => setHelpOpen(true), []);
  const closeHelp = useCallback(() => setHelpOpen(false), []);
  const openArchive = useCallback(() => setSearchOpen(true), []);
  const isBroadsheet = skin === "broadsheet";
  const isClaude = skin === "claude";
  const hasArchiveSearch = isBroadsheet || isClaude;
  // Broadsheet's utility icons use the thinner cut; every other skin keeps bold.
  const utilityIconStroke = isBroadsheet ? 1.75 : 2.25;
  useGlobalShortcuts({ helpOpen, onOpenHelp: openHelp, onCloseHelp: closeHelp, ...(hasArchiveSearch ? { onOpenArchive: openArchive } : {}) });
  // A Broadsheet story in the installed app can trade the bottom tabs for its
  // own toolbar. Mobile web and every other skin keep the tabs.
  const isStoryRoute = /^\/(sessions|terms)\/[^/]+\/?$/.test(pathname);
  const hideBottomNav = isBroadsheet && standalone && isStoryRoute && mobileArticlePattern === "toolbar";
  const isSectionRoute = pathname === "/sessions" || pathname === "/inbox" || pathname === "/terms" || pathname === "/review" || pathname === "/stats";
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
    { workspace: "sessions", to: "/sessions", label: "Sessions", folio: "A1", Icon: Layers },
    { workspace: "inbox", to: "/inbox", label: "Inbox", folio: "A3", Icon: Inbox },
    { workspace: "terms", to: "/terms", label: "Terms", folio: "B1", Icon: BookOpenText },
    { workspace: "review", to: "/review", label: "Review", folio: "B3", Icon: Eye },
    { workspace: "stats", to: "/stats", label: "Stats", folio: "C1", Icon: ChartBar },
  ] as const;
  const bottomDestinations = isBroadsheet ? destinations.filter(destination => destination.workspace !== "stats") : destinations;
  const bottomNav = <div className={`app-bottom-nav grid ${isBroadsheet ? "grid-cols-4" : "grid-cols-5"} gap-1 rounded-[22px] border-2 border-ink bg-card p-1.5 shadow-hard-lg`}>{bottomDestinations.map(destination => <NavLink key={destination.to} to={destination.to} aria-label={destination.label} title={destination.label} className={({ isActive }) => `flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-2xl border-2 px-0.5 py-1 transition-transform ${isActive ? "border-sticker-ink bg-primary text-sticker-ink shadow-hard-sm" : "border-transparent text-muted-foreground hover:bg-secondary"}`}>{({ isActive }) => <><destination.Icon size={22} strokeWidth={isActive ? utilityIconStroke + 0.5 : utilityIconStroke} aria-hidden /><span className="text-[0.6875rem] font-black uppercase leading-none tracking-wider">{destination.label}</span></>}</NavLink>)}</div>;
  const accountItemClass = "flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm font-semibold text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50";
  const renderAccountItems = (close: () => void) => <>
    <Link to="/settings" onClick={close} className={accountItemClass}><Settings strokeWidth={utilityIconStroke} aria-hidden className="size-4 shrink-0" />Settings</Link>
    {isBroadsheet && <>
      <Link to="/stats" onClick={close} className={accountItemClass}><ChartBar strokeWidth={utilityIconStroke} aria-hidden className="size-4 shrink-0" />Stats</Link>
      <button type="button" onClick={() => { close(); setSearchOpen(true); }} className={accountItemClass}><Search aria-hidden className="size-4 shrink-0" />Search the archive</button>
      <button type="button" onClick={() => { close(); openHelp(); }} className={accountItemClass}><CircleQuestionMark strokeWidth={utilityIconStroke} aria-hidden className="size-4 shrink-0" />Keyboard shortcuts</button>
      {installPrompt && <button type="button" onClick={() => { close(); void install(); }} className={accountItemClass}><Download strokeWidth={utilityIconStroke} aria-hidden className="size-4 shrink-0" />Install app</button>}
    </>}
    {isClaude && <Link to="/settings?tab=appearance" onClick={close} className={accountItemClass}><Palette strokeWidth={utilityIconStroke} aria-hidden className="size-4 shrink-0" />Appearance</Link>}
    <div className="mt-1 border-t border-border pt-1">
      <button type="button" onClick={() => { close(); logoutMutation.mutate(); }} disabled={logoutMutation.isPending} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm font-semibold text-destructive transition-colors hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50 disabled:opacity-60"><LogOut strokeWidth={utilityIconStroke} aria-hidden className="size-4 shrink-0" />{logoutMutation.isPending ? "Signing out…" : "Log out"}</button>
    </div>
  </>;

  return <div data-chrome-hidden={chromeHidden} data-mobile-article={isBroadsheet ? mobileArticleMode : undefined} data-immersive={immersive ? "true" : undefined} data-claude-sidebar={isClaude && !immersive ? (claudeSidebarCollapsed ? "collapsed" : "expanded") : undefined} className={`paper-grid relative isolate w-full min-w-0 overflow-x-clip ${isMomentRoute ? "flex h-dvh flex-col overflow-hidden" : "min-h-dvh"} ${immersive ? "pt-[env(safe-area-inset-top)]" : ""} ${isClaude && !immersive ? `${claudeSidebarCollapsed ? "lg:pl-[64px]" : "lg:pl-[288px]"} transition-[padding] duration-[180ms] ease-out motion-reduce:transition-none` : ""}`}>
    <a href="#main-content" className="skip-link sr-only focus:not-sr-only focus:left-3 focus:top-3 focus:z-[100] focus:rounded-lg focus:border-2 focus:border-ink focus:bg-card focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:shadow-hard">Skip to content</a>
    <SakuraAtmosphere />
    {!immersive && !isClaude && <header data-hidden={chromeHidden} className={`app-header sticky top-0 z-30 w-full border-b border-border bg-background ${isMomentRoute ? "hidden md:block" : ""}`}>
      <div className="broadsheet-dateline" aria-hidden="true">
        <span>{formatEditionDate(new Date())}</span>
        <span className="broadsheet-tagline">All the words fit to print</span>
        <span className="broadsheet-edition">A1</span>
        <span className="broadsheet-late"><span className="broadsheet-late-dot" aria-hidden="true" />Late Edition · Edisi Malam</span>
      </div>
      <div data-header-bar className="mx-auto flex h-14 w-full max-w-[1500px] items-center gap-2 px-4 sm:px-6 md:h-16 md:gap-3 md:px-8">
        <Link to="/" data-header-brand className="group flex min-w-0 shrink-0 items-center gap-2.5" aria-label="Wordkeep home">
          <span className="app-mark grid size-9 shrink-0 place-items-center overflow-hidden rounded-xl border border-ink bg-ink transition-transform group-active:scale-95 md:size-10">
            <BrandTile className="size-full" />
          </span>
          <span className="hidden min-w-0 flex-col leading-none min-[380px]:flex">
            <span className="flex min-w-0 items-baseline gap-1.5">
              <span className="broadsheet-the" aria-hidden="true">The</span>
              <span className="wordmark truncate text-[1.0625rem] font-black tracking-[-0.03em] md:text-lg">Wordkeep</span>
            </span>
            <span className="mt-1 hidden truncate text-[0.6875rem] font-medium leading-none text-muted-foreground lg:block">Your words, your pace.</span>
          </span>
        </Link>
        <nav aria-label="Workspace" className="app-nav ml-auto hidden items-center gap-0.5 md:flex">{destinations.map(destination => <NavLink key={destination.to} to={destination.to} className={({ isActive }) => `flex min-h-9 items-center rounded-lg px-2 font-heading text-[0.8125rem] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50 lg:px-3 lg:text-sm ${isActive ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-secondary/70 hover:text-foreground"}`}>{destination.label}</NavLink>)}</nav>
        <Link to="/sessions" className="broadsheet-today">Today’s Paper</Link>
        <div className="ml-auto flex items-center gap-0.5 sm:gap-1 md:ml-0">
          <Button variant="ghost" size="icon" className="broadsheet-search" title="Search the archive (⌘K)" aria-label="Search your archive" onClick={openArchive}>
            <Search />
          </Button>
          <Button variant="ghost" size="icon" className="app-action hidden md:inline-flex" onClick={openHelp} aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)"><CircleQuestionMark strokeWidth={utilityIconStroke} /></Button>
          <InstallButton />
          <Popover open={accountOpen} onOpenChange={setAccountOpen}>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="icon" className="app-action" aria-label="Account" title="Account"><CircleUserRound strokeWidth={utilityIconStroke} /></Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-[min(15rem,calc(100vw-2rem))] p-2">
              {renderAccountItems(() => setAccountOpen(false))}
            </PopoverContent>
          </Popover>
        </div>
      </div>
      <ScrollProgress />
    </header>}
    {!immersive && isClaude && <>
      <ClaudeSidebar destinations={destinations} collapsed={claudeSidebarCollapsed} onToggleCollapsed={() => setClaudeSidebarCollapsed(value => !value)} accountMenuItems={renderAccountItems} installAvailable={Boolean(installPrompt)} onInstall={() => void install()} onOpenSearch={openArchive} onOpenHelp={openHelp} expandedQueues={claudeExpandedQueues} onToggleQueues={toggleClaudeQueues} onExpandQueues={expandClaudeQueues} />
      <ClaudeMobileHeader drawerOpen={claudeDrawerOpen} onOpenMenu={() => setClaudeDrawerOpen(true)} />
      <ClaudeDrawer open={claudeDrawerOpen} onOpenChange={setClaudeDrawerOpen} destinations={destinations} accountMenuItems={renderAccountItems} installAvailable={Boolean(installPrompt)} onInstall={() => void install()} onOpenSearch={openArchive} onOpenHelp={openHelp} expandedQueues={claudeExpandedQueues} onToggleQueues={toggleClaudeQueues} onExpandQueues={expandClaudeQueues} />
    </>}
    {!immersive && isBroadsheet && isSectionRoute && <nav className="broadsheet-section-rail" aria-label="Sections">
      {destinations.map(destination => <NavLink key={destination.to} to={destination.to} className={({ isActive }) => isActive ? "is-active" : undefined}>{destination.label}</NavLink>)}
    </nav>}
    <div className={immersive ? "relative z-20" : undefined}>
      <OfflineBanner />
      <InstallBanner />
    </div>
    <div id="main-content" tabIndex={-1} className={isMomentRoute ? "relative z-10 min-h-0 min-w-0 flex-1 overflow-hidden outline-none" : immersive ? "relative z-10 min-w-0 outline-none" : isClaude ? "relative z-10 pb-[calc(24px_+_env(safe-area-inset-bottom))] outline-none md:pb-0" : "relative z-10 pb-[calc(120px_+_env(safe-area-inset-bottom))] outline-none md:pb-0"}>
      <Outlet />
    </div>
    {!immersive && !isMomentRoute && <footer className="broadsheet-footer">
      <div className="broadsheet-footer-inner">
        <div className="broadsheet-footer-brand">
          <Link to="/" className="wordmark">Wordkeep</Link>
          <p>A daily record of the words you meet. Set in Newsreader, Libre Franklin, and IBM Plex Mono.</p>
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
              <li><Link to="/inbox">Inbox</Link></li>
              <li><Link to="/sessions">Word of the day</Link></li>
            </ul>
          </div>
          <div>
            <p className="broadsheet-kicker">The paper</p>
            <ul>
              <li><Link to="/sessions">Front page</Link></li>
              <li><Link to="/review">Review desk</Link></li>
              <li><Link to="/stats">The Almanac</Link></li>
              <li><button type="button" onClick={() => window.print()}>Print edition</button></li>
            </ul>
          </div>
          <div>
            <p className="broadsheet-kicker">Tools &amp; about</p>
            <ul>
              <li><button type="button" onClick={() => setSearchOpen(true)}>Search the archive</button></li>
              <li><button type="button" onClick={openHelp}>Keyboard shortcuts</button></li>
              <li><Link to="/settings">Settings</Link></li>
              <li><Link to="/settings?tab=appearance">Appearance</Link></li>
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
          <p>Latest edition · {formatDate(new Date().toISOString(), { dateStyle: "medium" })}</p>
        </div>
      </div>
    </footer>}
    {!immersive && !isMomentRoute && <div className="broadsheet-print-footer" aria-hidden="true">
      <span>Wordkeep · Page {printFolio(pathname)}</span>
      <span>{typeof window === "undefined" ? pathname : window.location.href}</span>
    </div>}
    {!immersive && !hideBottomNav && (!isClaude || isMomentRoute) && <nav aria-label="Workspace" data-hidden={chromeHidden} data-selection-hidden={captureSelection.active ? "true" : "false"} inert={captureSelection.active ? true : undefined} aria-hidden={captureSelection.active || undefined} className={`${isMomentRoute ? "relative shrink-0 px-3 pt-2 pb-[calc(12px_+_env(safe-area-inset-bottom))]" : "app-bottom-bar fixed inset-x-3 bottom-[calc(12px_+_env(safe-area-inset-bottom))] z-30"} md:hidden`}>{bottomNav}</nav>}
    <ShortcutHelpDialog open={helpOpen} onOpenChange={setHelpOpen} archiveSearch={hasArchiveSearch} captureDetail={pathname.startsWith("/captures/")} />
    {hasArchiveSearch && searchOpen && <Suspense fallback={null}><ArchiveSearchDialog open onOpenChange={setSearchOpen} /></Suspense>}
  </div>;
}
