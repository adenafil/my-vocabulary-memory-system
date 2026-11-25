import type { ReactNode } from "react";
import { BrandMark } from "@/components/brand/sakura-mark";
import { TONE_BG, TONE_INK, type StickerTone } from "@/lib/tones";
import { cn } from "@/lib/utils";

/** A capsule sticker label, pinned to card edges or standing alone. */
export function Sticker({ tone = "yellow", className, children }: { tone?: StickerTone; className?: string; children: ReactNode }) {
  return <span data-tone={tone} className={cn("sticker-label inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border-2 px-2.5 py-0.5 font-mono text-[0.6875rem] font-bold uppercase tracking-[0.1em] shadow-hard-sm", TONE_BG[tone], TONE_INK[tone], className)}>{children}</span>;
}

/** An icon sitting on a colored sticker square. */
export function IconSticker({ tone = "yellow", size = "md", className, children }: { tone?: StickerTone; size?: "sm" | "md" | "lg"; className?: string; children: ReactNode }) {
  return <span data-icon-sticker className={cn("grid shrink-0 place-items-center rounded-xl border-2 shadow-hard-sm", TONE_BG[tone], TONE_INK[tone], size === "sm" ? "size-8" : size === "lg" ? "size-14" : "size-10", className)}>{children}</span>;
}

/** Route-level pending state: the mark on a yellow disc, wearing a loading sticker. */
export function StickerLoader({ label = "Loading…" }: { label?: string }) {
  return <div role="status" aria-live="polite" className="grid place-items-center gap-6">
    <span className="sticker-loader-disc sticker-bob grid size-24 place-items-center rounded-full border-[3px] border-sticker-ink bg-sticker-yellow shadow-hard-lg">
      <BrandMark className="wordspark-breathe size-12 text-sticker-ink" />
    </span>
    <span className="sticker-loader-label inline-flex items-center rounded-full border-2 border-sticker-ink bg-sticker-pink px-4 py-1.5 font-mono text-xs font-bold uppercase tracking-[0.16em] text-sticker-ink shadow-hard-sm">{label}</span>
  </div>;
}
