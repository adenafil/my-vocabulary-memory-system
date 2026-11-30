import { Article, NavigationArrow } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";
import { setMobileArticlePattern, useMobileArticlePattern, type MobileArticlePattern } from "./mobile-article-pattern";

const OPTIONS: Array<{ value: MobileArticlePattern; label: string; description: string; Icon: typeof Article }> = [
  { value: "toolbar", label: "Story toolbar", description: "In the installed app, replace the bottom tabs with Save, Share, Listen, and More while a story is open.", Icon: Article },
  { value: "tabs", label: "Bottom tabs", description: "Keep the bottom tabs and leave the story tools inline under the byline.", Icon: NavigationArrow },
];

/** Reader preference for the Broadsheet phone layout. Stored on this device. */
export function MobileArticleSetting() {
  const pattern = useMobileArticlePattern();
  return <div>
    <p className="text-sm leading-relaxed text-muted-foreground">How a Broadsheet story behaves in the installed app. Mobile web always keeps the bottom tabs, and the desktop layout never changes.</p>
    <div role="group" aria-label="Mobile article navigation" className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
      {OPTIONS.map(option => {
        const active = pattern === option.value;
        return <button
          key={option.value}
          type="button"
          aria-pressed={active}
          onClick={() => setMobileArticlePattern(option.value)}
          className={cn(
            "flex min-h-16 items-start gap-3 rounded-xl border-2 px-3 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50",
            active ? "border-sticker-ink bg-primary text-sticker-ink shadow-hard-sm" : "border-ink bg-card hover:bg-secondary",
          )}
        >
          <option.Icon size={20} weight={active ? "fill" : "bold"} aria-hidden className="mt-0.5 shrink-0" />
          <span className="min-w-0">
            <span className="block text-sm font-bold">{option.label}</span>
            <span className={cn("mt-0.5 block text-xs leading-snug", active ? "opacity-80" : "text-muted-foreground")}>{option.description}</span>
          </span>
        </button>;
      })}
    </div>
    <p className="mt-3 font-mono text-[0.6875rem] uppercase tracking-[0.12em] text-muted-foreground">Stored on this device</p>
  </div>;
}
