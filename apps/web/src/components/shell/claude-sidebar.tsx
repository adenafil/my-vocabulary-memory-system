import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useQuery } from "@tanstack/react-query";
import { CaretUpDown, DownloadSimple, List, MagnifyingGlass, PencilSimple, Question, SidebarSimple, X } from "@phosphor-icons/react";
import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { Link, NavLink } from "react-router";
import { WordsparkMark } from "@/components/brand/wordspark";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { sessionQuery } from "@/features/auth/auth";
import { listSessions } from "@/features/sessions/session-api";
import type { CaptureSession } from "@/types/api";
import { cn } from "@/lib/utils";
import { ScrollProgress } from "./scroll-progress";

/** Persisted collapse state for the Claude sidebar (expanded on first visit). */
export const CLAUDE_SIDEBAR_STORAGE_KEY = "wordkeep-claude-sidebar.v1";

export function readClaudeSidebarCollapsed(): boolean {
  try {
    return window.localStorage.getItem(CLAUDE_SIDEBAR_STORAGE_KEY) === "collapsed";
  } catch {
    return false;
  }
}

/** Claude's sidebar runs one step larger than the rest of the UI. Source Sans 3
 *  carries a smaller x-height than Anthropic Sans, so phones step up to 16px
 *  while the desktop rail holds at 15px. */
const claudeSidebarText = "text-base lg:text-[15px]";
const claudeSidebarRow = "min-h-10 lg:min-h-9";

export type ClaudeDestination = {
  to: string;
  label: string;
  workspace: string;
  Icon: ComponentType<{ size?: number | string; weight?: "regular" | "fill" | "bold"; className?: string }>;
};

/** The account popover body, built by the shell so header and sidebar share
 *  the same Settings / Log out behaviour; `close` dismisses the popover. */
export type ClaudeAccountMenuItems = (close: () => void) => ReactNode;

type SidebarSharedProps = {
  destinations: readonly ClaudeDestination[];
  accountMenuItems: ClaudeAccountMenuItems;
  installAvailable: boolean;
  onInstall: () => void;
  onOpenSearch: () => void;
  onOpenHelp: () => void;
};

function SidebarTooltip({ label }: { label: string }) {
  return <span aria-hidden="true" className="claude-tooltip">{label}</span>;
}

function userInitials(username: string | undefined): string {
  return username?.trim().slice(0, 2).toUpperCase() || "?";
}

/** Footer account row: avatar chip + username, popover opening above. */
function ClaudeAccountMenu({ collapsed, items }: { collapsed: boolean; items: ClaudeAccountMenuItems }) {
  const session = useQuery(sessionQuery);
  const username = session.data?.user?.username;
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={username ? `Account ${username}` : "Account"}
          aria-expanded={open}
          className={cn(
            "claude-nav-link claude-sidebar-link group relative flex items-center rounded-lg text-left transition-colors",
            claudeSidebarText,
            collapsed ? "mx-auto size-10 justify-center px-0" : "min-h-11 w-full gap-2.5 px-2 py-1.5",
          )}
        >
          <span
            aria-hidden="true"
            className="claude-avatar grid size-8 shrink-0 place-items-center rounded-full text-[11px] font-semibold"
          >
            {username ? userInitials(username) : "?"}
          </span>
          {collapsed ? (
            <>
              <span className="sr-only">Account</span>
              {!open && <SidebarTooltip label="Account" />}
            </>
          ) : (
            <>
              <span className="min-w-0 flex-1">
                <span className={cn("block truncate font-medium leading-tight", claudeSidebarText)}>{username ?? "Account"}</span>
                <span className="mt-0.5 block text-[13px] leading-tight text-muted-foreground">Free</span>
              </span>
              <CaretUpDown size={16} aria-hidden className="shrink-0 text-muted-foreground" />
            </>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-[min(15rem,calc(100vw-2rem))] p-2">
        {items(close)}
      </PopoverContent>
    </Popover>
  );
}

function recentSessionLabel(session: CaptureSession): string {
  return session.name || session.sourceTitle || "Untitled Session";
}

/** Recent sessions, mirroring the Recents list in Claude's sidebar. Renders
 *  nothing while loading, on error, or when the archive is empty. */
function ClaudeRecents({ onNavigate }: { onNavigate?: (() => void) | undefined }) {
  const recentsQuery = useQuery({
    queryKey: ["sessions", "recent", 6],
    queryFn: ({ signal }) => listSessions({ limit: 6, signal }),
    staleTime: 30_000,
  });
  const sessions = recentsQuery.data?.sessions ?? [];
  if (sessions.length === 0) return null;

  return (
    <div className="mt-4">
      <p className="px-2.5 pb-1.5 text-[13px] font-medium text-muted-foreground">Recents</p>
      <ul className="grid grid-cols-1 gap-0.5">
        {sessions.slice(0, 5).map(session => (
          <li key={session.id} className="min-w-0">
            <NavLink
              to={`/sessions/${session.id}`}
              onClick={onNavigate}
              title={recentSessionLabel(session)}
              className={cn(
                "claude-nav-link flex min-w-0 items-center rounded-md px-2.5 transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50",
                claudeSidebarRow,
                claudeSidebarText,
              )}
            >
              <span className="min-w-0 flex-1 truncate">{recentSessionLabel(session)}</span>
            </NavLink>
          </li>
        ))}
      </ul>
      {sessions.length > 5 && (
        <Link
          to="/sessions"
          onClick={onNavigate}
          className="mt-1 inline-flex min-h-8 items-center rounded-md px-2.5 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50 lg:text-[13px]"
        >
          Show more
        </Link>
      )}
    </div>
  );
}

type SidebarContentProps = SidebarSharedProps & {
  collapsed: boolean;
  /** Toggle (desktop) or close (drawer) control beside the brand lockup. */
  headerControl?: ReactNode;
  onNavigate?: () => void;
};

function SidebarContent({
  destinations,
  collapsed,
  accountMenuItems,
  installAvailable,
  onInstall,
  onOpenSearch,
  onOpenHelp,
  headerControl,
  onNavigate,
}: SidebarContentProps) {
  const runSecondary = (action: () => void) => () => {
    onNavigate?.();
    action();
  };

  const secondaryClass = cn(
    "claude-nav-link claude-sidebar-link relative flex items-center rounded-md transition-colors",
    claudeSidebarRow,
    claudeSidebarText,
    collapsed ? "mx-auto h-9 w-10 justify-center px-0" : "gap-2.5 px-2.5",
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className={collapsed ? "flex shrink-0 flex-col items-center gap-1 px-2 pt-4 pb-2" : "flex shrink-0 items-center gap-2 px-3 pt-4 pb-3"}>
        <Link
          to="/"
          aria-label="Wordkeep home"
          onClick={onNavigate}
          className="flex min-w-0 items-center gap-2"
        >
          <WordsparkMark className="claude-brand-spark size-5 shrink-0" />
          {!collapsed ? <span className="wordmark min-w-0 truncate leading-none">Wordkeep</span> : <span className="sr-only">Wordkeep</span>}
        </Link>
        {!collapsed && <span className="flex-1" />}
        {headerControl}
      </div>

      <div className={cn("flex min-h-0 flex-1 flex-col", collapsed ? "px-2" : "px-3")}>
        <Link
          to="/sessions?new=1"
          onClick={onNavigate}
          aria-label={collapsed ? "New session" : undefined}
          className={cn(
            "claude-cta claude-sidebar-link group relative flex shrink-0 items-center rounded-lg font-medium transition-[background-color,border-color] duration-150 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50",
            claudeSidebarText,
            collapsed ? "mx-auto size-10 justify-center" : "min-h-10 w-full gap-2.5 px-3 lg:min-h-9",
          )}
        >
          <PencilSimple size={18} weight="regular" aria-hidden className="shrink-0" />
          {collapsed ? (
            <>
              <span className="sr-only">New session</span>
              <SidebarTooltip label="New session" />
            </>
          ) : (
            "New session"
          )}
        </Link>

        <div className={cn("mt-4 min-h-0 flex-1 pb-2", !collapsed && "overflow-y-auto")}>
          {!collapsed && <ClaudeRecents onNavigate={onNavigate} />}

          {!collapsed && <div aria-hidden="true" className="claude-divider mx-2.5 my-2.5" />}

          <nav aria-label="Workspace">
            <ul className="grid gap-0.5">
              {destinations.map(destination => {
                const Icon = destination.Icon;
                return (
                  <li key={destination.to}>
                    <NavLink
                      to={destination.to}
                      aria-label={collapsed ? destination.label : undefined}
                      onClick={onNavigate}
                      className={cn(
                        "claude-nav-link claude-sidebar-link group relative flex items-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50",
                        claudeSidebarRow,
                        claudeSidebarText,
                        collapsed ? "mx-auto h-9 w-10 justify-center px-0" : "gap-2.5 px-2.5",
                      )}
                    >
                      {({ isActive }) => (
                        <>
                          <Icon size={18} weight={isActive ? "fill" : "regular"} aria-hidden className="shrink-0" />
                          {collapsed ? (
                            <>
                              <span className="sr-only">{destination.label}</span>
                              <SidebarTooltip label={destination.label} />
                            </>
                          ) : (
                            destination.label
                          )}
                        </>
                      )}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </nav>

          <div aria-hidden="true" className="claude-divider mx-2.5 my-2.5" />

          <div className="grid gap-0.5">
            <button type="button" className={secondaryClass} onClick={runSecondary(onOpenSearch)}>
              <MagnifyingGlass size={18} weight="regular" aria-hidden className="shrink-0" />
              {collapsed ? (
                <>
                  <span className="sr-only">Search the archive</span>
                  <SidebarTooltip label="Search the archive" />
                </>
              ) : (
                "Search the archive"
              )}
            </button>
            <button type="button" className={secondaryClass} onClick={runSecondary(onOpenHelp)}>
              <Question size={18} weight="regular" aria-hidden className="shrink-0" />
              {collapsed ? (
                <>
                  <span className="sr-only">Keyboard shortcuts</span>
                  <SidebarTooltip label="Keyboard shortcuts" />
                </>
              ) : (
                "Keyboard shortcuts"
              )}
            </button>
            {installAvailable && (
              <button type="button" className={secondaryClass} onClick={runSecondary(onInstall)}>
                <DownloadSimple size={18} weight="regular" aria-hidden className="shrink-0" />
                {collapsed ? (
                  <>
                    <span className="sr-only">Install app</span>
                    <SidebarTooltip label="Install app" />
                  </>
                ) : (
                  "Install app"
                )}
              </button>
            )}
          </div>
        </div>

        <div className="shrink-0 pt-2 pb-3">
          <ClaudeAccountMenu collapsed={collapsed} items={accountMenuItems} />
        </div>
      </div>
    </div>
  );
}

/** Fixed desktop sidebar: 288px expanded, 64px collapsed. Mobile uses the
 *  drawer below instead, so this stays `hidden` under `lg`. */
export function ClaudeSidebar({
  collapsed,
  onToggleCollapsed,
  ...shared
}: SidebarSharedProps & { collapsed: boolean; onToggleCollapsed: () => void }) {
  const toggle = (
    <button
      type="button"
      aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
      aria-expanded={!collapsed}
      aria-controls="claude-sidebar"
      onClick={onToggleCollapsed}
      className="claude-nav-link claude-sidebar-link relative grid size-8 shrink-0 place-items-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50"
    >
      <SidebarSimple size={16} weight="regular" aria-hidden />
      {collapsed && <SidebarTooltip label="Expand sidebar" />}
    </button>
  );

  return (
    <aside
      id="claude-sidebar"
      aria-label="Sidebar"
      className={cn(
        "claude-sidebar fixed inset-y-0 left-0 z-40 hidden flex-col transition-[width] duration-[180ms] ease-out motion-reduce:transition-none lg:flex",
        collapsed ? "w-[64px]" : "w-[288px]",
      )}
    >
      <SidebarContent {...shared} collapsed={collapsed} headerControl={toggle} />
    </aside>
  );
}

/** Mobile navigation drawer: the same sidebar content in a modal panel,
 *  dismissed on navigation, Esc, backdrop click, or at the `lg` breakpoint. */
export function ClaudeDrawer({
  open,
  onOpenChange,
  ...shared
}: SidebarSharedProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
  useEffect(() => {
    if (!open || typeof window.matchMedia !== "function") return;
    const desktop = window.matchMedia("(min-width: 1024px)");
    const onChange = () => {
      if (desktop.matches) onOpenChange(false);
    };
    onChange();
    desktop.addEventListener("change", onChange);
    return () => desktop.removeEventListener("change", onChange);
  }, [open, onOpenChange]);

  const close = (
    <DialogPrimitive.Close asChild>
      <button
        type="button"
        aria-label="Close menu"
        className="grid size-10 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50"
      >
        <X size={20} weight="bold" aria-hidden />
      </button>
    </DialogPrimitive.Close>
  );

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-overlay/65 data-[state=open]:animate-in data-[state=open]:fade-in data-[state=closed]:animate-out data-[state=closed]:fade-out" />
        <DialogPrimitive.Content
          id="claude-sidebar-drawer"
          aria-describedby={undefined}
          className="claude-drawer fixed inset-y-0 left-0 z-50 flex h-dvh w-full max-w-none flex-col pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] focus:outline-none data-[state=open]:animate-in data-[state=open]:slide-in-from-left data-[state=closed]:animate-out data-[state=closed]:slide-out-to-left"
        >
          <DialogPrimitive.Title className="sr-only">Navigation menu</DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">Wordkeep workspace navigation and account actions.</DialogPrimitive.Description>
          <SidebarContent {...shared} collapsed={false} headerControl={close} onNavigate={() => onOpenChange(false)} />
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** Slim sticky bar for small screens: menu button, brand, progress rail.
 *  It never tucks away on scroll, like the desktop sidebar. */
export function ClaudeMobileHeader({ drawerOpen, onOpenMenu }: { drawerOpen: boolean; onOpenMenu: () => void }) {
  return (
    <header className="claude-mobile-header sticky top-0 z-30 pt-[env(safe-area-inset-top)] lg:hidden">
      <div className="flex h-14 w-full items-center gap-2 px-4">
        <button
          type="button"
          aria-label="Open menu"
          aria-expanded={drawerOpen}
          aria-controls="claude-sidebar-drawer"
          onClick={onOpenMenu}
          className="grid size-10 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50"
        >
          <List size={20} weight="bold" aria-hidden />
        </button>
        <Link to="/" aria-label="Wordkeep home" className="flex min-w-0 items-center gap-2">
          <WordsparkMark className="claude-brand-spark size-5 shrink-0" />
          <span className="wordmark truncate leading-none">Wordkeep</span>
        </Link>
      </div>
      <ScrollProgress />
    </header>
  );
}
