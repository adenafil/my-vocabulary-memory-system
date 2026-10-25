import { Check, Flower, Moon, Sticker, Sun, TerminalWindow } from "@phosphor-icons/react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { SKINS, type SkinDefinition, type ThemeMode } from "./skins";
import { useTheme } from "./theme-provider";

const SKIN_ICONS = { terminal: TerminalWindow, album: Sticker, garden: Flower } as const;

function SkinPreview({ skin, mode }: { skin: SkinDefinition; mode: ThemeMode }) {
  const palette = skin.palette[mode];
  const isAlbum = skin.id === "album";
  const isGarden = skin.id === "garden";
  const radius = isAlbum ? 6 : isGarden ? 7 : 1;
  return (
    <div
      aria-hidden
      className="overflow-hidden border"
      style={{
        background: palette.bg,
        borderColor: palette.line,
        color: palette.text,
        fontFamily: skin.mono ? "var(--font-mono)" : isGarden ? '"Nunito Variable", var(--font-sans)' : "var(--font-sans)",
        boxShadow: isAlbum ? `3px 3px 0 ${palette.line}` : isGarden ? `0 6px 16px ${palette.line}33` : "none",
        borderRadius: isAlbum ? 10 : isGarden ? 14 : 3,
      }}
    >
      <div className="flex items-center gap-1 border-b px-2 py-1.5" style={{ borderColor: palette.line }}>
        <span className="size-1.5 rounded-full" style={{ background: palette.signal }} />
        <span className="size-1.5 rounded-full" style={{ background: palette.line, opacity: 0.6 }} />
        <span className="ml-auto text-[8px] font-bold uppercase tracking-[0.14em]" style={{ color: palette.muted }}>
          {isAlbum ? "album" : isGarden ? "garden" : "~/wordkeep"}
        </span>
      </div>
      <div className="space-y-1.5 p-2.5">
        <div className="h-2 w-2/3" style={{ background: palette.text, opacity: 0.9, borderRadius: radius }} />
        <div className="h-1 w-full" style={{ background: palette.muted, opacity: 0.45, borderRadius: radius }} />
        <div className="h-1 w-4/5" style={{ background: palette.muted, opacity: 0.3, borderRadius: radius }} />
        <div className="flex gap-1 pt-1.5">
          <span className="px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wide" style={{ background: palette.accent, color: palette.accentInk, borderRadius: isAlbum ? 6 : isGarden ? 999 : 1 }}>Save</span>
          <span className="border px-1.5 py-0.5 text-[8px] uppercase tracking-wide" style={{ borderColor: palette.line, color: palette.text, borderRadius: isAlbum || isGarden ? 999 : 1 }}>Tag</span>
        </div>
      </div>
    </div>
  );
}

export function AppearanceDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { skin, mode, setSkin, setMode } = useTheme();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(720px,calc(100%-2rem))]">
        <DialogHeader>
          <DialogTitle>Appearance</DialogTitle>
          <DialogDescription>Choose a skin and a register. Saved on this device.</DialogDescription>
        </DialogHeader>
        <div role="group" aria-label="Theme skin" className="grid gap-3 sm:grid-cols-3">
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
                  <span className={cn("ml-auto grid size-5 place-items-center rounded-full border", active ? "border-sticker-ink bg-primary text-sticker-ink" : "border-border text-transparent")}>
                    <Check size={12} weight="bold" aria-hidden />
                  </span>
                </span>
                <span className="mt-1 block font-mono text-[9px] font-bold uppercase tracking-[0.12em] text-muted-foreground">{definition.tagline}</span>
                <span className="mt-1.5 block text-xs leading-relaxed text-muted-foreground">{definition.description}</span>
              </button>
            );
          })}
        </div>
        <div className="mt-6">
          <p className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Register</p>
          <div role="group" aria-label="Color register" className="mt-2 grid grid-cols-2 gap-2">
            {(["light", "dark"] as const).map(option => {
              const active = mode === option;
              const Icon = option === "dark" ? Moon : Sun;
              return (
                <button
                  key={option}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setMode(option)}
                  className={cn(
                    "flex min-h-11 items-center justify-center gap-2 rounded-xl border-2 px-3 font-heading text-sm font-bold capitalize transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50",
                    active ? "border-sticker-ink bg-primary text-sticker-ink" : "border-ink bg-card hover:bg-secondary",
                  )}
                >
                  <Icon size={16} weight="bold" aria-hidden />
                  {option}
                </button>
              );
            })}
          </div>
        </div>
        <p className="mt-4 border-t-2 border-ink pt-3 font-mono text-[9px] uppercase tracking-[0.12em] text-muted-foreground">Stored on this device · switch any time</p>
      </DialogContent>
    </Dialog>
  );
}
