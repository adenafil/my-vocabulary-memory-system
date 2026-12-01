import { Check, FilmStrip, FlowerLotus, Monitor, Moon, MoonStars, Newspaper, PaintBrush, Sticker, Sun, TerminalWindow } from "@phosphor-icons/react";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { pwaIconPath } from "./pwa-assets";
import { DEFAULT_SKIN, SKINS, type SkinDefinition, type ThemeMode, type ThemePreference } from "./skins";
import { useTheme } from "./theme-provider";

const SKIN_ICONS = { terminal: TerminalWindow, album: Sticker, broadsheet: Newspaper, studio: PaintBrush, cinema: FilmStrip, midnight: MoonStars, sakura: FlowerLotus } as const;

function SkinPreview({ skin, mode }: { skin: SkinDefinition; mode: ThemeMode }) {
  const palette = skin.palette[mode];
  const { fontFamily, radius, shadow, label, chipRadius } = skin.preview;
  const barRadius = radius === 0 ? 0 : Math.max(2, Math.round(radius / 2));
  const boxShadow = shadow === "hard" ? `3px 3px 0 ${palette.line}` : shadow === "soft" ? `0 6px 16px ${palette.line}33` : "none";
  return (
    <div
      aria-hidden
      className="overflow-hidden border"
      style={{
        background: palette.bg,
        borderColor: palette.line,
        color: palette.text,
        fontFamily,
        boxShadow,
        borderRadius: radius,
      }}
    >
      <div className="flex items-center gap-1 border-b px-2 py-1.5" style={{ borderColor: palette.line }}>
        <span className="size-1.5 rounded-full" style={{ background: palette.signal, borderRadius: 999 }} />
        <span className="size-1.5 rounded-full" style={{ background: palette.line, opacity: 0.6, borderRadius: 999 }} />
        <span className="ml-auto text-[0.6875rem] font-bold uppercase tracking-[0.14em]" style={{ color: palette.muted }}>
          {label}
        </span>
      </div>
      <div className="space-y-1.5 p-2.5">
        <div className="h-2 w-2/3" style={{ background: palette.text, opacity: 0.9, borderRadius: barRadius }} />
        <div className="h-1 w-full" style={{ background: palette.muted, opacity: 0.45, borderRadius: barRadius }} />
        <div className="h-1 w-4/5" style={{ background: palette.muted, opacity: 0.3, borderRadius: barRadius }} />
        <div className="flex gap-1 pt-1.5">
          <span className="px-1.5 py-0.5 text-[0.6875rem] font-bold uppercase tracking-wide" style={{ background: palette.accent, color: palette.accentInk, borderRadius: chipRadius }}>Save</span>
          <span className="border px-1.5 py-0.5 text-[0.6875rem] uppercase tracking-wide" style={{ borderColor: palette.line, color: palette.text, borderRadius: chipRadius }}>Tag</span>
        </div>
      </div>
    </div>
  );
}

export function SkinGrid() {
  const { skin, mode, setSkin } = useTheme();
  return <div role="group" aria-label="Theme skin" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
    {SKINS.map(definition => {
      const Icon = SKIN_ICONS[definition.id];
      const active = skin === definition.id;
      return (
        <button
          key={definition.id}
          type="button"
          aria-pressed={active}
          onClick={() => setSkin(definition.id)}
          className={cn(
            "rounded-2xl border-2 p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50",
            active ? "border-sticker-ink bg-secondary" : "border-ink bg-card hover:bg-secondary/60",
          )}
        >
          <SkinPreview skin={definition} mode={mode} />
          <span className="mt-3 flex items-center gap-2">
            <Icon size={16} weight="bold" aria-hidden />
            <span className="text-sm font-black">{definition.name}</span>
            {definition.id === DEFAULT_SKIN && <span className="rounded-full border border-border px-1.5 py-0.5 font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">Default</span>}
            <span className={cn("ml-auto grid size-5 place-items-center rounded-full border", active ? "border-sticker-ink bg-primary text-sticker-ink" : "border-border text-transparent")}>
              <Check size={12} weight="bold" aria-hidden />
            </span>
          </span>
          <span className="mt-1 block font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">{definition.tagline}</span>
          <span className="mt-1.5 block text-xs leading-relaxed text-muted-foreground">{definition.description}</span>
        </button>
      );
    })}
  </div>;
}

const REGISTER_OPTIONS: ReadonlyArray<{ value: ThemePreference; label: string; Icon: typeof Sun }> = [
  { value: "system", label: "System", Icon: Monitor },
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
];

export function RegisterSettings() {
  const { skin, mode, preference, setPreference } = useTheme();
  return <>
    <div role="group" aria-label="Color register" className="grid grid-cols-3 gap-2">
      {REGISTER_OPTIONS.map(({ value, label, Icon }) => {
        const active = preference === value;
        return (
          <button
            key={value}
            type="button"
            aria-pressed={active}
            onClick={() => setPreference(value)}
            className={cn(
              "flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl border-2 px-2 font-heading text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50",
              active ? "border-sticker-ink bg-primary text-sticker-ink" : "border-ink bg-card hover:bg-secondary",
            )}
          >
            <Icon size={16} weight="bold" aria-hidden />
            {label}
          </button>
        );
      })}
    </div>
    <p className="mt-3 font-mono text-[0.6875rem] uppercase tracking-[0.12em] text-muted-foreground">System follows this device ({mode}) · pinned registers stay put</p>
    <div className="mt-3 flex items-center gap-3 border-t border-border pt-3">
      <img src={pwaIconPath(skin, mode, 192)} alt="" width={40} height={40} className="size-10 shrink-0 rounded-xl border border-border" />
      <div className="min-w-0">
        <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">Install icon</p>
        <p className="mt-0.5 text-xs leading-snug text-muted-foreground">Follows this skin when you install. An app already on your home screen keeps its old icon until you reinstall or re-add it.</p>
      </div>
    </div>
  </>;
}

export function AppearancePanel() {
  return <div className="space-y-6">
    <section>
      <h3 className="text-lg font-black">Skin</h3>
      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">Pick the visual language for the whole app.</p>
      <div className="mt-3"><SkinGrid /></div>
    </section>
    <section>
      <h3 className="text-lg font-black">Register</h3>
      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">Follow your device or pin the light or dark treatment of the current skin.</p>
      <div className="mt-3"><RegisterSettings /></div>
    </section>
  </div>;
}

export function AppearanceDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(1040px,calc(100%-2rem))] max-sm:inset-x-2 max-sm:top-[max(0.5rem,env(safe-area-inset-top))] max-sm:bottom-[max(0.5rem,env(safe-area-inset-bottom))] max-sm:max-h-none max-sm:w-auto max-sm:translate-x-0 max-sm:translate-y-0">
        <DialogHeader>
          <DialogTitle>Appearance</DialogTitle>
          <DialogDescription>Choose a skin and a register. Saved on this device.</DialogDescription>
        </DialogHeader>
        <DialogBody data-testid="appearance-scroll">
          <SkinGrid />
        </DialogBody>
        <DialogFooter>
          <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.14em] text-muted-foreground">Register</p>
          <RegisterSettings />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
