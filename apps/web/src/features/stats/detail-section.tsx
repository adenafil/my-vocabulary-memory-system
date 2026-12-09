import { CaretDown } from "@phosphor-icons/react";
import { useState } from "react";
import { LearningDetail } from "@/features/stats/learning-section";
import { ReviewHealthSection } from "@/features/stats/review-health-section";

/**
 * Progressive disclosure for the deeper stats: due forecast, review hours,
 * rating movement, queue/recognition detail, spacing, leakage, and the
 * pace projection. Closed by default so the page opens with the summary.
 */
export function StatsDetail() {
  const [open, setOpen] = useState(false);

  return <section aria-label="Detail and trends" className="mt-10">
    <button
      type="button"
      aria-expanded={open}
      aria-controls="stats-detail-content"
      onClick={() => setOpen((value) => !value)}
      className="flex w-full items-center justify-between gap-4 rounded-2xl border-2 border-ink bg-card p-5 text-left shadow-hard outline-none transition-transform hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
    >
      <span>
        <span className="block font-mono text-[0.6875rem] font-bold uppercase tracking-[0.16em] text-muted-foreground">Keep digging</span>
        <span className="mt-1 block text-2xl font-black">Detail &amp; trends</span>
        <span className="mt-1 block text-sm text-muted-foreground">Due forecast, review hours, how ratings move, queue health, spacing, leakage, and pace projections.</span>
      </span>
      <CaretDown weight="bold" aria-hidden className={`size-6 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
    </button>

    {open && <div id="stats-detail-content" className="mt-6 space-y-6">
      <LearningDetail />
      <ReviewHealthSection />
    </div>}
  </section>;
}
