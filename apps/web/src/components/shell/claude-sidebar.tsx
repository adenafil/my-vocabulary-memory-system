import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, ChevronsUpDown, CircleQuestionMark, Download, Ellipsis, Inbox, List, MessageCircle, Monitor, Moon, PanelLeft, Pencil, Pin, Search, Sun, Trash, X } from "lucide-react";
import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router";
import { toast } from "sonner";
import { WordsparkMark } from "@/components/brand/wordspark";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { sessionQuery } from "@/features/auth/auth";
import { isThemePreference } from "@/features/theme/skins";
import { useTheme } from "@/features/theme/theme-provider";
import { listCaptures } from "@/features/captures/capture-api";
import { deleteSession, listSessions, setSessionPinned } from "@/features/sessions/session-api";
import { SessionEditDialog } from "@/features/sessions/session-edit-dialog";
import { markdownToPlainText } from "@/lib/markdown";
import { useDrawerSwipe } from "@/lib/use-drawer-swipe";
import type { Capture, CaptureSession } from "@/types/api";
import { cn } from "@/lib/utils";
import { ClaudeInboxActionSheet, ClaudeInboxMenuItems, useClaudeInboxCaptureActions } from "./claude-inbox-actions";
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
const claudeRowTriggerClass = "absolute right-1 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-md text-muted-foreground transition-[opacity,background-color,color] hover:bg-secondary hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50";

export type ClaudeDestination = {
  to: string;
  label: string;
  workspace: string;
  Icon: ComponentType<{ size?: number | string; strokeWidth?: number; fill?: string; className?: string }>;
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
  /** Recents queue expansion is owned by the shell so it survives sidebar
   *  collapse and drawer remounts. */
  expandedQueues: ReadonlySet<string>;
  onToggleQueues: (sessionId: string) => void;
  onExpandQueues: (sessionId: string) => void;
};

function SidebarTooltip({ label }: { label: string }) {
  return <span aria-hidden="true" className="claude-tooltip">{label}</span>;
}

function userInitials(username: string | undefined): string {
  return username?.trim().slice(0, 2).toUpperCase() || "?";
}

const CLAUDE_THEME_OPTIONS = [
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
  { value: "system", label: "System", Icon: Monitor },
] as const;

/** Footer account row: avatar chip + username, popover opening above. */
function ClaudeAccountMenu({ collapsed, items }: { collapsed: boolean; items: ClaudeAccountMenuItems }) {
  const session = useQuery(sessionQuery);
  const { preference, setPreference } = useTheme();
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
                <span className="mt-0.5 block text-[13px] leading-tight text-muted-foreground">Ultra</span>
              </span>
              <ChevronsUpDown size={16} aria-hidden className="shrink-0 text-muted-foreground" />
            </>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-[min(15rem,calc(100vw-2rem))] p-2">
        <div className="px-1 pb-2">
          <p className="pb-1.5 text-[13px] font-medium text-foreground">Theme</p>
          <Select
            value={preference}
            onValueChange={value => {
              if (isThemePreference(value)) setPreference(value);
            }}
          >
            <SelectTrigger aria-label="Theme" className="min-h-10 rounded-lg border border-border bg-input px-2.5 text-sm">
              <SelectValue placeholder="Theme" />
            </SelectTrigger>
            <SelectContent>
              {CLAUDE_THEME_OPTIONS.map(({ value, label, Icon }) => (
                <SelectItem key={value} value={value}>
                  <span className="inline-flex items-center gap-2">
                    <Icon size={15} strokeWidth={2} aria-hidden />
                    {label}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div aria-hidden="true" className="mt-2 border-t border-border" />
        </div>
        {items(close)}
      </PopoverContent>
    </Popover>
  );
}

function recentSessionLabel(session: CaptureSession): string {
  return session.name || session.sourceTitle || "Untitled Session";
}

function ClaudeShowMore({ label, onClick, busy }: { label: string; onClick: () => void; busy: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      disabled={busy}
      className="mt-1 inline-flex min-h-8 items-center rounded-md px-2.5 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50 disabled:opacity-60 lg:text-[13px]"
    >
      {busy ? "Loading…" : "Show more"}
    </button>
  );
}

type SessionActionHandlers = {
  onTogglePin: (session: CaptureSession) => void;
  onRename: (session: CaptureSession) => void;
  onDelete: (session: CaptureSession) => void;
};

function SessionMenuItems({ session, onTogglePin, onRename, onDelete }: SessionActionHandlers & { session: CaptureSession }) {
  return (
    <>
      <DropdownMenuItem onSelect={() => onTogglePin(session)}>
        <Pin aria-hidden /> {session.pinnedAt ? "Unpin session" : "Pin session"}
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => onRename(session)}>
        <Pencil aria-hidden /> Rename session
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem className="text-destructive focus:bg-destructive/10 focus:text-destructive" onSelect={() => onDelete(session)}>
        <Trash aria-hidden /> Delete session
      </DropdownMenuItem>
    </>
  );
}

/** Claude's mobile session menu: a bottom action sheet that sits above the
 *  navigation drawer, with the same pin/rename/delete actions as the desktop
 *  dropdown. */
function ClaudeSessionActionSheet({ session, open, onOpenChange, onTogglePin, onRename, onDelete }: SessionActionHandlers & { session: CaptureSession; open: boolean; onOpenChange: (open: boolean) => void }) {
  const label = recentSessionLabel(session);
  const run = (action: (session: CaptureSession) => void) => () => {
    onOpenChange(false);
    action(session);
  };
  const actionClass = "flex min-h-12 w-full items-center gap-3 rounded-lg px-3 text-left text-base font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50";

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[60] bg-overlay/65 data-[state=open]:animate-in data-[state=open]:fade-in data-[state=closed]:animate-out data-[state=closed]:fade-out" />
        <DialogPrimitive.Content className="fixed inset-x-0 bottom-0 z-[70] rounded-t-2xl border-t border-border bg-card px-2 pb-[calc(env(safe-area-inset-bottom)+0.5rem)] pt-2 shadow-[0_-8px_30px_rgba(0,0,0,0.12)] focus:outline-none data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom data-[state=closed]:animate-out data-[state=closed]:slide-out-to-bottom">
          <div className="px-2 pb-2 pt-2">
            <DialogPrimitive.Title className="truncate text-sm font-semibold text-foreground">{label}</DialogPrimitive.Title>
            <DialogPrimitive.Description className="text-[13px] text-muted-foreground">Session actions</DialogPrimitive.Description>
          </div>
          <div className="grid gap-0.5">
            <button type="button" className={actionClass} onClick={run(onTogglePin)}>
              <Pin size={20} aria-hidden className="shrink-0 text-muted-foreground" />
              {session.pinnedAt ? "Unpin session" : "Pin session"}
            </button>
            <button type="button" className={actionClass} onClick={run(onRename)}>
              <Pencil size={20} aria-hidden className="shrink-0 text-muted-foreground" />
              Rename session
            </button>
            <button type="button" className={cn(actionClass, "text-destructive hover:bg-destructive/10")} onClick={run(onDelete)}>
              <Trash size={20} aria-hidden className="shrink-0" />
              Delete session
            </button>
          </div>
          <div aria-hidden="true" className="mx-2 my-1 border-t border-border" />
          <DialogPrimitive.Close asChild>
            <button type="button" className={cn(actionClass, "justify-center text-muted-foreground")}>Cancel</button>
          </DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** Recent sessions, mirroring the Recents list in Claude's sidebar. Renders
 *  nothing while loading, on error, or when the archive is empty. The list is
 *  cursor-paged ten at a time, and each row carries Claude's 3-dot actions:
 *  a dropdown on the desktop rail and a bottom sheet in the mobile drawer. */
function ClaudeRecents({
  onNavigate,
  expandedQueues,
  onToggleQueues,
  onExpandQueues,
}: {
  onNavigate?: (() => void) | undefined;
  expandedQueues: ReadonlySet<string>;
  onToggleQueues: (sessionId: string) => void;
  onExpandQueues: (sessionId: string) => void;
}) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const [sheetSession, setSheetSession] = useState<CaptureSession | null>(null);
  const [editSession, setEditSession] = useState<CaptureSession | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CaptureSession | null>(null);

  const recentsQuery = useInfiniteQuery({
    queryKey: ["sessions", "recent"],
    queryFn: ({ pageParam, signal }) => listSessions({ limit: 10, ...(pageParam ? { cursor: pageParam } : {}), signal }),
    initialPageParam: "",
    getNextPageParam: page => page.nextCursor ?? undefined,
    staleTime: 30_000,
  });
  const sessions = [...new Map((recentsQuery.data?.pages.flatMap(page => page.sessions) ?? []).map(session => [session.id, session])).values()];

  const pin = useMutation({
    mutationFn: ({ session, pinned }: { session: CaptureSession; pinned: boolean }) => setSessionPinned(session.id, pinned),
    onSuccess: async data => {
      client.setQueryData(["session-detail", data.session.id], data);
      await client.resetQueries({ queryKey: ["sessions", "recent"] });
      await client.invalidateQueries({ queryKey: ["sessions"], predicate: query => query.queryKey[1] !== "recent" });
      toast.success(data.session.pinnedAt ? "Session pinned." : "Session unpinned.");
    },
    onError: error => toast.error(error.message),
  });

  const remove = useMutation({
    mutationFn: ({ session, disposition }: { session: CaptureSession; disposition: "detach" | "delete" }) => deleteSession(session.id, disposition),
    onSuccess: async (_data, variables) => {
      const deletedId = variables.session.id;
      setDeleteTarget(null);
      client.removeQueries({ queryKey: ["session-detail", deletedId] });
      await Promise.all([
        client.resetQueries({ queryKey: ["sessions", "recent"] }),
        client.invalidateQueries({ queryKey: ["sessions"], predicate: query => query.queryKey[1] !== "recent" }),
        client.invalidateQueries({ queryKey: ["captures"] }),
        client.invalidateQueries({ queryKey: ["capture-counts"] }),
        client.invalidateQueries({ queryKey: ["stats-activity"] }),
      ]);
      toast.success("Session deleted.");
      if (pathname === `/sessions/${deletedId}`) void navigate("/sessions");
    },
    onError: error => toast.error(error.message),
  });

  const togglePin = (session: CaptureSession) => pin.mutate({ session, pinned: !session.pinnedAt });
  const openRename = (session: CaptureSession) => setEditSession(session);
  const openDelete = (session: CaptureSession) => setDeleteTarget(session);
  const statusParam = new URLSearchParams(search).get("status");
  const activeSession = sessions.find(session => `/sessions/${session.id}` === pathname);
  const activeSessionId = activeSession?.id;
  const activeQueueCount = statusParam === "in_progress"
    ? activeSession?.inProgressCount ?? 0
    : statusParam === "inbox"
      ? activeSession?.inboxCount ?? 0
      : 0;
  useEffect(() => {
    // Reveal the matching queue on a deep link or queue jump, but never fight
    // a manual collapse while the same route stays open.
    if (!activeSessionId || activeQueueCount <= 0) return;
    onExpandQueues(activeSessionId);
  }, [activeQueueCount, activeSessionId, onExpandQueues, statusParam]);
  const triggerClass = claudeRowTriggerClass;

  if (sessions.length === 0) return null;

  return (
    <div className="mt-4">
      <p className="claude-section-label px-2.5 pb-1.5 text-[13px] font-medium text-muted-foreground">Recents</p>
      <ul className="grid grid-cols-1 gap-0.5">
        {sessions.map(session => {
          const label = recentSessionLabel(session);
          const active = pathname === `/sessions/${session.id}`;
          const inProgressCount = session.inProgressCount ?? 0;
          const inboxCount = session.inboxCount ?? 0;
          const queues = [
            ...(inProgressCount > 0 ? [{ status: "in_progress", label: "In progress", count: inProgressCount }] : []),
            ...(inboxCount > 0 ? [{ status: "inbox", label: "Inbox", count: inboxCount }] : []),
          ] as const;
          const hasQueues = queues.length > 0;
          const expanded = hasQueues && expandedQueues.has(session.id);
          const activeQueueStatus = active ? queues.find(queue => queue.status === statusParam)?.status : undefined;
          return (
            <li key={session.id} className="claude-recents-row group/row min-w-0">
              <div className="relative flex min-w-0 items-center">
                <Link
                  to={`/sessions/${session.id}`}
                  onClick={onNavigate}
                  title={label}
                  data-active={active ? "true" : undefined}
                  aria-current={active && !activeQueueStatus ? "page" : undefined}
                  className={cn(
                    "claude-nav-link flex min-w-0 flex-1 items-center rounded-md pl-2.5 transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50",
                    hasQueues ? "pr-[4.5rem]" : "pr-9",
                    claudeSidebarRow,
                    claudeSidebarText,
                  )}
                >
                  <MessageCircle size={16} strokeWidth={1.75} aria-hidden className="mr-2 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{label}</span>
                  {session.pinnedAt && <Pin size={13} fill="currentColor" aria-hidden className="ml-1.5 shrink-0 text-muted-foreground" />}
                </Link>
                {hasQueues && (
                  <button
                    type="button"
                    aria-label={`${expanded ? "Collapse" : "Expand"} queues for ${label}`}
                    aria-expanded={expanded}
                    onClick={() => onToggleQueues(session.id)}
                    className="absolute right-10 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50"
                  >
                    <ChevronRight
                      size={15}
                      strokeWidth={2.25}
                      aria-hidden
                      className={cn("transition-transform motion-reduce:transition-none", expanded && "rotate-90")}
                    />
                  </button>
                )}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label={`Actions for ${label}`}
                      className={cn(triggerClass, "hidden lg:grid", active ? "opacity-100" : "opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 data-[state=open]:opacity-100")}
                    >
                      <Ellipsis size={20} strokeWidth={2.25} aria-hidden />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="min-w-[12rem]">
                    <SessionMenuItems session={session} onTogglePin={togglePin} onRename={openRename} onDelete={openDelete} />
                  </DropdownMenuContent>
                </DropdownMenu>
                <button
                  type="button"
                  aria-label={`Session actions for ${label}`}
                  className={cn(triggerClass, "lg:hidden")}
                  onClick={() => setSheetSession(session)}
                >
                  <Ellipsis size={20} strokeWidth={2.25} aria-hidden />
                </button>
              </div>
              {expanded && (
                <ul className="mb-0.5 mt-0.5 grid gap-0.5 pl-8">
                  {queues.map(queue => (
                    <li key={queue.status}>
                      <Link
                        to={`/sessions/${session.id}?status=${queue.status}`}
                        onClick={onNavigate}
                        aria-label={`${queue.label} (${queue.count})`}
                        aria-current={activeQueueStatus === queue.status ? "page" : undefined}
                        className="claude-nav-link flex min-h-8 items-center gap-2 rounded-md pl-2.5 pr-2.5 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50 lg:min-h-7 lg:text-[13px]"
                      >
                        <span
                          aria-hidden="true"
                          className={cn(
                            "size-1.5 shrink-0 rounded-full",
                            queue.status === "in_progress" ? "bg-[var(--mark-yellow)]" : "bg-[var(--mark-pink)]",
                          )}
                        />
                        <span className="min-w-0 flex-1 truncate">{queue.label}</span>
                        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">({queue.count})</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      {recentsQuery.hasNextPage && (
        <ClaudeShowMore label="Show more recents" onClick={() => void recentsQuery.fetchNextPage()} busy={recentsQuery.isFetchingNextPage} />
      )}
      {sheetSession && (
        <ClaudeSessionActionSheet
          session={sheetSession}
          open
          onOpenChange={open => !open && setSheetSession(null)}
          onTogglePin={togglePin}
          onRename={openRename}
          onDelete={openDelete}
        />
      )}
      {editSession && (
        <SessionEditDialog
          session={editSession}
          trigger={null}
          open
          onOpenChange={open => !open && setEditSession(null)}
        />
      )}
      {deleteTarget && (
        <AlertDialog open onOpenChange={open => !open && setDeleteTarget(null)}>
          <AlertDialogContent className="z-[60] max-h-[calc(100dvh-2rem)] overflow-y-auto sm:w-[min(620px,calc(100%-2rem))]">
            <AlertDialogHeader className="space-y-3">
              <AlertDialogTitle>What should happen to the captures?</AlertDialogTitle>
              <AlertDialogDescription>Keep them as loose captures and preserve effective source metadata, or permanently delete “{recentSessionLabel(deleteTarget)}” and every capture inside it.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter className="mt-8 flex-col gap-4 sm:flex-row">
              <AlertDialogCancel className="w-full sm:w-auto sm:flex-1">Cancel</AlertDialogCancel>
              <Button type="button" variant="secondary" className="w-full sm:w-auto sm:flex-1" disabled={remove.isPending} onClick={() => remove.mutate({ session: deleteTarget, disposition: "detach" })}>Keep captures</Button>
              <AlertDialogAction className="w-full sm:w-auto sm:flex-1" disabled={remove.isPending} onClick={() => remove.mutate({ session: deleteTarget, disposition: "delete" })}>Delete session &amp; captures</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  );
}

/** One-line label for an inbox row, matching the capture card's precedence:
 *  context, then the text passage or source title, then the filename. */
function inboxCaptureLabel(capture: Capture): string {
  const context = markdownToPlainText(capture.contextText ?? "").trim();
  if (context) return context;
  if (capture.kind === "text") {
    const passage = markdownToPlainText(capture.textContent ?? "").trim();
    if (passage) return passage;
  }
  return capture.sourceTitle?.trim()
    || capture.originalFilename?.trim()
    || (capture.kind === "moment" || capture.hasContent !== false ? "Untitled capture" : "Content cleared");
}

/** Inbox captures that are still waiting for curation, kept beside Recents so
 *  the queue is reachable without opening the Inbox workspace. */
function ClaudeInbox({ onNavigate }: { onNavigate?: (() => void) | undefined }) {
  const { pathname } = useLocation();
  const [sheetCapture, setSheetCapture] = useState<Capture | null>(null);
  const { perform, pending, dialogs } = useClaudeInboxCaptureActions();
  const inboxQuery = useInfiniteQuery({
    queryKey: ["captures", "inbox", "sidebar"],
    queryFn: ({ pageParam, signal }) => listCaptures({ status: "inbox", limit: 10, ...(pageParam ? { cursor: pageParam } : {}), signal }),
    initialPageParam: "",
    getNextPageParam: page => page.nextCursor ?? undefined,
    staleTime: 30_000,
  });
  const captures = [...new Map((inboxQuery.data?.pages.flatMap(page => page.captures) ?? []).map(capture => [capture.id, capture])).values()];

  const overlays = <>
    {sheetCapture && (
      <ClaudeInboxActionSheet
        capture={sheetCapture}
        label={inboxCaptureLabel(sheetCapture)}
        open
        onOpenChange={open => !open && setSheetCapture(null)}
        onAction={action => perform(sheetCapture, action)}
        pending={pending}
      />
    )}
    {dialogs}
  </>;

  if (captures.length === 0) return overlays;

  return (
    <>
      <div className="mt-4">
        <p className="claude-section-label px-2.5 pb-1.5 text-[13px] font-medium text-muted-foreground">Inbox</p>
        <ul className="grid grid-cols-1 gap-0.5">
          {captures.map(capture => {
            const label = inboxCaptureLabel(capture);
            const active = pathname === `/captures/${capture.id}`;
            return (
              <li key={capture.id} className="claude-inbox-row group/row relative min-w-0">
                <Link
                  to={`/captures/${capture.id}`}
                  onClick={onNavigate}
                  title={label}
                  className={cn(
                    "claude-nav-link flex min-w-0 items-center rounded-md pl-2.5 pr-9 transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50",
                    claudeSidebarRow,
                    claudeSidebarText,
                  )}
                >
                  <Inbox size={16} strokeWidth={1.75} aria-hidden className="mr-2 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{label}</span>
                </Link>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label={`Actions for ${label}`}
                      className={cn(claudeRowTriggerClass, "hidden lg:grid", active ? "opacity-100" : "opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 data-[state=open]:opacity-100")}
                    >
                      <Ellipsis size={20} strokeWidth={2.25} aria-hidden />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="min-w-[12rem]">
                    <ClaudeInboxMenuItems capture={capture} onAction={action => perform(capture, action)} pending={pending} />
                  </DropdownMenuContent>
                </DropdownMenu>
                <button
                  type="button"
                  aria-label={`Capture actions for ${label}`}
                  className={cn(claudeRowTriggerClass, "lg:hidden")}
                  onClick={() => setSheetCapture(capture)}
                >
                  <Ellipsis size={20} strokeWidth={2.25} aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
        {inboxQuery.hasNextPage && (
          <ClaudeShowMore label="Show more inbox captures" onClick={() => void inboxQuery.fetchNextPage()} busy={inboxQuery.isFetchingNextPage} />
        )}
      </div>
      {overlays}
    </>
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
  expandedQueues,
  onToggleQueues,
  onExpandQueues,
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
          <Pencil size={18} aria-hidden className="shrink-0" />
          {collapsed ? (
            <>
              <span className="sr-only">New session</span>
              <SidebarTooltip label="New session" />
            </>
          ) : (
            "New session"
          )}
        </Link>

        <div data-claude-sidebar-scroll="" className={cn("mt-4 min-h-0 flex-1 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden", !collapsed && "overflow-y-auto")}>
          {!collapsed && (
            <ClaudeRecents
              onNavigate={onNavigate}
              expandedQueues={expandedQueues}
              onToggleQueues={onToggleQueues}
              onExpandQueues={onExpandQueues}
            />
          )}
          {!collapsed && <ClaudeInbox onNavigate={onNavigate} />}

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
                          <Icon size={18} strokeWidth={isActive ? 2.5 : 2} aria-hidden className="shrink-0" />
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
              <Search size={18} aria-hidden className="shrink-0" />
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
              <CircleQuestionMark size={18} aria-hidden className="shrink-0" />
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
                <Download size={18} aria-hidden className="shrink-0" />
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
      <PanelLeft size={16} aria-hidden />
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

  const { setOverlayNode, setContentNode } = useDrawerSwipe({ open, onOpenChange });

  const close = (
    <DialogPrimitive.Close asChild>
      <button
        type="button"
        aria-label="Close menu"
        className="claude-drawer-close grid size-10 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50"
      >
        <X size={20} strokeWidth={2.25} aria-hidden />
      </button>
    </DialogPrimitive.Close>
  );

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay ref={setOverlayNode} className="fixed inset-0 z-40 bg-overlay/65 data-[state=open]:animate-in data-[state=open]:fade-in data-[state=closed]:animate-out data-[state=closed]:fade-out" />
        <DialogPrimitive.Content
          ref={setContentNode}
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
          <List size={20} strokeWidth={2.25} aria-hidden />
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
