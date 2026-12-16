import { Bell, BookOpenText, ChartBar, Download, Eye, Settings, Key, Palette, Volume2, Layers, Inbox, SquarePlay } from "lucide-react";
import type { ReactNode } from "react";
import { useSearchParams } from "react-router";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ApiKeysSettings } from "@/features/api-keys/api-keys-dialog";
import { MobileArticleSetting } from "@/features/broadsheet/mobile-article-setting";
import { ReviewCardsSettings } from "@/features/notifications/review-cards-settings";
import { useReviewCards } from "@/features/notifications/use-review-cards";
import { usePreferences, useUpdatePreferences } from "@/features/preferences/use-preferences";
import { DailyGoalSetting, ReviewSpacingSetting } from "@/features/preferences/review-settings";
import { ZoomLockSetting } from "@/features/preferences/zoom-lock-setting";
import { useInstallPrompt } from "@/features/pwa/install-prompt";
import { VoiceSettings } from "@/features/speech/voice-picker";
import { AppearancePanel } from "@/features/theme/appearance-dialog";
import { YouTubeCookieSettings } from "@/features/video-imports/youtube-cookie-settings";
import { usePageTitle } from "@/lib/use-page-title";
import { cn } from "@/lib/utils";
import type { DefaultWorkspace } from "@/types/api";

const startPages: Array<{ workspace: DefaultWorkspace; label: string; Icon: typeof Layers }> = [
  { workspace: "sessions", label: "Sessions", Icon: Layers },
  { workspace: "inbox", label: "Inbox", Icon: Inbox },
  { workspace: "terms", label: "Terms", Icon: BookOpenText },
  { workspace: "review", label: "Review", Icon: Eye },
  { workspace: "stats", label: "Stats", Icon: ChartBar },
];

function SettingsCard({ title, eyebrow, icon, children, id }: {
  title: string;
  eyebrow: string;
  icon: ReactNode;
  children: ReactNode;
  id: string;
}) {
  return <section aria-labelledby={id} className="rounded-2xl border-2 border-ink bg-card p-5 shadow-hard">
    <p className="flex items-center gap-1.5 font-mono text-[0.6875rem] font-bold uppercase tracking-[0.16em] text-muted-foreground">{icon}{eyebrow}</p>
    <h2 id={id} className="mt-1 text-xl font-black">{title}</h2>
    <div className="mt-4">{children}</div>
  </section>;
}

function StartPageSetting() {
  const preferences = usePreferences();
  const update = useUpdatePreferences();
  const current = preferences.data?.defaultWorkspace ?? "sessions";

  return <SettingsCard title="Start page" eyebrow="General" icon={<Layers strokeWidth={2.25} aria-hidden className="size-3.5" />} id="start-page-title">
    <p className="text-sm leading-relaxed text-muted-foreground">The workspace opened when you visit Wordkeep.</p>
    <div role="group" aria-label="Start page" className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
      {startPages.map((page) => {
        const active = current === page.workspace;
        return <button
          key={page.workspace}
          type="button"
          aria-pressed={active}
          disabled={update.isPending}
          onClick={() => { if (!active) update.mutate({ defaultWorkspace: page.workspace }); }}
          className={cn(
            "flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl border-2 px-2 py-2 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50 disabled:opacity-60",
            active ? "border-sticker-ink bg-primary text-sticker-ink shadow-hard-sm" : "border-ink bg-card hover:bg-secondary",
          )}
        >
          <page.Icon size={20} strokeWidth={active ? 2.5 : 2} aria-hidden />
          {page.label}
        </button>;
      })}
    </div>
  </SettingsCard>;
}

function NotificationSettings() {
  const cards = useReviewCards();

  if (cards.stateQuery.isPending) return <Skeleton className="h-80 rounded-2xl" />;
  if (cards.stateQuery.isError) return <Alert>{cards.stateQuery.error.message}</Alert>;
  if (!cards.state?.supported) {
    return <Alert>Review cards are not configured on this server yet. Ask the owner to add Web Push keys, then come back.</Alert>;
  }

  return <ReviewCardsSettings cards={cards} />;
}

function InstallSetting() {
  const { prompt, install } = useInstallPrompt();
  return <SettingsCard title="Install the app" eyebrow="Appearance" icon={<Download strokeWidth={2.25} aria-hidden className="size-3.5" />} id="install-app-title">
    <p className="text-sm leading-relaxed text-muted-foreground">Install Wordkeep for a full-screen window and an icon on your home screen. The icon follows the skin and register you choose above.</p>
    {prompt
      ? <Button type="button" className="mt-3" onClick={() => void install()}><Download strokeWidth={2.25} /> Install Wordkeep</Button>
      : <p className="mt-3 rounded-xl border-2 border-dashed border-ink bg-muted/40 p-3 text-xs leading-snug text-muted-foreground">Already installed, or this browser is not offering an install prompt right now. On iPhone, use Share → Add to Home Screen.</p>}
  </SettingsCard>;
}

const settingsTabClass = "w-full min-h-14 justify-start gap-2 rounded-2xl border-ink bg-card px-3 text-left text-[0.8125rem] text-foreground data-[state=inactive]:hover:bg-secondary sm:px-4 sm:text-sm md:min-h-12";

const SETTINGS_TABS = ["review", "notifications", "appearance", "general"] as const;
type SettingsTab = (typeof SETTINGS_TABS)[number];

function settingsTabFromParam(value: string | null): SettingsTab {
  return value !== null && (SETTINGS_TABS as readonly string[]).includes(value)
    ? value as SettingsTab
    : "review";
}

export function SettingsPage() {
  usePageTitle("Settings");
  const [params, setParams] = useSearchParams();
  const tab = settingsTabFromParam(params.get("tab"));
  const changeTab = (value: string) => {
    setParams(current => {
      const next = new URLSearchParams(current);
      next.set("tab", value);
      return next;
    }, { replace: true });
  };

  return <main data-page="settings" className="mx-auto w-full max-w-[1100px] overflow-x-clip px-4 py-8 md:px-8 md:py-16">
    <header data-page-header className="border-b-2 border-ink pb-8">
      <div className="flex items-center gap-2 font-mono text-[0.6875rem] font-bold uppercase tracking-[0.16em] text-muted-foreground"><Settings strokeWidth={2.25} aria-hidden /> Settings</div>
      <h1 className="mt-4 text-[clamp(2.5rem,10vw,3.75rem)] font-black leading-[0.92] tracking-[-0.04em]">Make it yours.</h1>
      <p data-page-dek className="mt-4 max-w-[58ch] text-sm leading-relaxed text-muted-foreground sm:text-base">Review rhythm, cards, appearance, and the tools that connect Wordkeep to your devices — all in one place.</p>
    </header>

    <Tabs value={tab} onValueChange={changeTab} orientation="vertical" className="mt-8 grid gap-6 md:grid-cols-[220px_minmax(0,1fr)] md:items-start">
      <TabsList aria-label="Settings sections" className="grid w-full grid-cols-2 gap-2 overflow-visible rounded-none border-0 bg-transparent p-0 shadow-none md:flex md:flex-col md:gap-1.5">
        <TabsTrigger value="review" className={settingsTabClass}><Eye strokeWidth={2.25} aria-hidden /> Review</TabsTrigger>
        <TabsTrigger value="notifications" className={settingsTabClass}><Bell strokeWidth={2.25} aria-hidden /> Notifications</TabsTrigger>
        <TabsTrigger value="appearance" className={settingsTabClass}><Palette strokeWidth={2.25} aria-hidden /> Appearance</TabsTrigger>
        <TabsTrigger value="general" className={settingsTabClass}><Key strokeWidth={2.25} aria-hidden /> General</TabsTrigger>
      </TabsList>

      <TabsContent value="review" className="mt-0 min-w-0 space-y-6">
        <DailyGoalSetting />
        <ReviewSpacingSetting />
      </TabsContent>

      <TabsContent value="notifications" className="mt-0 min-w-0">
        <NotificationSettings />
      </TabsContent>

      <TabsContent value="appearance" className="mt-0 min-w-0 space-y-6">
        <SettingsCard title="Skin and register" eyebrow="Appearance" icon={<Palette strokeWidth={2.25} aria-hidden className="size-3.5" />} id="appearance-title">
          <AppearancePanel />
        </SettingsCard>
        <SettingsCard title="Pronunciation voice" eyebrow="Speech" icon={<Volume2 strokeWidth={2.25} aria-hidden className="size-3.5" />} id="voice-title">
          <VoiceSettings />
        </SettingsCard>
        <div className="broadsheet-only">
          <SettingsCard title="Mobile article navigation" eyebrow="Broadsheet" icon={<Eye strokeWidth={2.25} aria-hidden className="size-3.5" />} id="mobile-article-title">
            <MobileArticleSetting />
          </SettingsCard>
        </div>
        <ZoomLockSetting />
        <InstallSetting />
      </TabsContent>

      <TabsContent value="general" className="mt-0 min-w-0 space-y-6">
        <StartPageSetting />
        <SettingsCard title="Termux API keys" eyebrow="General" icon={<Key strokeWidth={2.25} aria-hidden className="size-3.5" />} id="api-keys-title">
          <p className="text-sm leading-relaxed text-muted-foreground">Keys let the Termux video importer upload frames without a browser session. Each key can only use the video import API.</p>
          <div className="mt-4"><ApiKeysSettings /></div>
        </SettingsCard>
        <SettingsCard title="YouTube cookies" eyebrow="Video imports" icon={<SquarePlay strokeWidth={2.25} aria-hidden className="size-3.5" />} id="youtube-cookies-title">
          <YouTubeCookieSettings />
        </SettingsCard>
      </TabsContent>
    </Tabs>
  </main>;
}
