import { Sticker } from "@/components/ui/sticker";
import { StatTile } from "@/features/stats/stat-tile";
import { RecognitionBadge } from "@/features/terms/recognition-badge";
import { TONE_BG, recognitionLabel, recognitionTone } from "@/lib/tones";
import { formatCalendarDate, formatDate } from "@/lib/utils";
import type { Recognition } from "@/types/api";
import { RECOGNITION_ORDER, type ReviewStats, type WeeklyReviewBucket } from "./review-stats";

const RECOGNITION_RANK: Record<Recognition, number> = { unknown: 0, familiar: 1, uncertain: 2, known: 3 };

function latestHint(stats: ReviewStats): string {
  if (!stats.latestRecognition) return "No rating yet";
  if (!stats.previousRecognition) return "First recorded rating";
  if (stats.latestRecognition === stats.previousRecognition) return "Same as the previous check-in";
  const direction = RECOGNITION_RANK[stats.latestRecognition] > RECOGNITION_RANK[stats.previousRecognition] ? "Up" : "Down";
  return `${direction} from ${recognitionLabel[stats.previousRecognition]}`;
}

function topRecognition(stats: ReviewStats): Recognition {
  return RECOGNITION_ORDER.reduce<Recognition>((best, current) =>
    stats.byRecognition[current] > stats.byRecognition[best] ? current : best,
  "unknown");
}

function RecognitionMixPanel({ stats }: { stats: ReviewStats }) {
  const top = topRecognition(stats);
  const topCount = stats.byRecognition[top];
  const summary = stats.total === 0
    ? "Ratings appear here after the first check-in."
    : topCount === stats.total
      ? `Every check-in landed on ${recognitionLabel[top]}.`
      : `Most check-ins landed on ${recognitionLabel[top]}.`;

  return <div className="rounded-2xl border-2 border-ink bg-card p-5 shadow-hard">
    <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.16em] text-muted-foreground">Recognition mix</p>
    <h2 className="mt-1 text-xl font-black">How it has felt</h2>
    <div
      className="mt-4 flex h-4 overflow-hidden rounded-full border-2 border-ink bg-muted"
      role="img"
      aria-label={`Recognition mix across ${stats.total.toLocaleString()} check-ins`}
    >
      {RECOGNITION_ORDER.map((recognition) => {
        const count = stats.byRecognition[recognition];
        const width = stats.total > 0 ? (count / stats.total) * 100 : 0;
        if (width === 0) return null;
        return <div
          key={recognition}
          className={`${TONE_BG[recognitionTone(recognition)]} border-r-2 border-ink last:border-r-0`}
          style={{ width: `${width}%` }}
          title={`${recognitionLabel[recognition]}: ${count.toLocaleString()}`}
        />;
      })}
    </div>
    <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
      {RECOGNITION_ORDER.map((recognition) => {
        const count = stats.byRecognition[recognition];
        const percent = stats.total > 0 ? Math.round((count / stats.total) * 100) : 0;
        return <div key={recognition} className="flex items-center justify-between gap-2 text-xs">
          <dt className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
            <span className={`size-2.5 shrink-0 rounded-full border border-ink ${TONE_BG[recognitionTone(recognition)]}`} aria-hidden />
            {recognitionLabel[recognition]}
          </dt>
          <dd className="font-mono font-bold">{count.toLocaleString()} <span className="font-normal text-muted-foreground">({percent}%)</span></dd>
        </div>;
      })}
    </dl>
    <p className="mt-4 rounded-xl border-2 border-dashed border-ink bg-muted/40 p-3 text-xs leading-snug text-muted-foreground">{summary}</p>
  </div>;
}

function ReturnRhythmPanel({ stats, buckets }: { stats: ReviewStats; buckets: WeeklyReviewBucket[] }) {
  const max = Math.max(1, ...buckets.map((bucket) => bucket.reviews));
  const activeWeeks = buckets.filter((bucket) => bucket.reviews > 0).length;
  const labeled = buckets.map((bucket, index) => ({
    ...bucket,
    showMonth: index === 0 || bucket.month !== buckets[index - 1]!.month,
  }));

  return <div className="rounded-2xl border-2 border-ink bg-card p-5 shadow-hard">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.16em] text-muted-foreground">Last 12 weeks</p>
        <h2 className="mt-1 text-xl font-black">Return rhythm</h2>
      </div>
      <Sticker tone="cyan">{activeWeeks} active {activeWeeks === 1 ? "week" : "weeks"}</Sticker>
    </div>
    <ol className="mt-5 grid grid-cols-12 gap-1 sm:gap-1.5" aria-label="Check-ins per week over the last 12 weeks">
      {labeled.map((bucket) => <li key={bucket.start} aria-label={`Week of ${formatCalendarDate(bucket.start)}: ${bucket.reviews} check-ins`} className="flex min-w-0 flex-col items-center gap-1">
        <span aria-hidden className="flex h-24 w-full items-end rounded-sm border-2 border-ink/30 bg-muted/20">
          <span
            className="block w-full rounded-t-sm border-b-2 border-ink/40 bg-sticker-cyan/70"
            style={{ height: bucket.reviews === 0 ? "2px" : `${Math.max(4, (bucket.reviews / max) * 100)}%` }}
          />
        </span>
        <span aria-hidden className="font-mono text-[0.6875rem] uppercase leading-none tracking-wide text-muted-foreground sm:text-[0.6875rem]">{bucket.showMonth ? bucket.month : ""}</span>
        <span aria-hidden className="font-mono text-[0.6875rem] font-black sm:text-[0.6875rem]">{bucket.reviews.toLocaleString()}</span>
      </li>)}
    </ol>
    <dl className="mt-5 grid grid-cols-2 gap-3">
      <StatTile
        label="Median gap"
        value={stats.medianIntervalDays === null ? "—" : `${stats.medianIntervalDays} ${stats.medianIntervalDays === 1 ? "day" : "days"}`}
        hint="Between two check-ins"
      />
      <StatTile
        label="Active days"
        value={stats.activeDays.toLocaleString()}
        hint={stats.firstReviewedAt ? `First ${formatDate(stats.firstReviewedAt, { dateStyle: "medium" })}` : "No check-ins yet"}
      />
    </dl>
    <p className="mt-4 text-xs leading-snug text-muted-foreground">Bars show how many deliberate check-ins landed in each week. Quiet weeks are normal.</p>
  </div>;
}

export function TermReviewStatsPanel({ stats, buckets }: { stats: ReviewStats; buckets: WeeklyReviewBucket[] }) {
  return <section aria-label="Review statistics" className="mt-8">
    <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <StatTile
        label="Total check-ins"
        value={stats.total.toLocaleString()}
        hint={stats.firstReviewedAt ? `Since ${formatDate(stats.firstReviewedAt, { dateStyle: "medium" })}` : "No check-ins yet"}
      />
      <StatTile
        label="Last check-in"
        value={stats.lastReviewedAt ? formatDate(stats.lastReviewedAt, { dateStyle: "medium" }) : "—"}
        hint={stats.lastReviewedAt ? formatDate(stats.lastReviewedAt, { timeStyle: "short" }) : "Not reviewed yet"}
      />
      <StatTile
        label="Last 30 days"
        value={stats.reviewsLast30Days.toLocaleString()}
        hint={`${stats.reviewsLast7Days.toLocaleString()} in the last 7 days`}
      />
      <StatTile
        label="Latest rating"
        value={stats.latestRecognition ? <RecognitionBadge value={stats.latestRecognition} /> : "—"}
        hint={latestHint(stats)}
      />
    </dl>
    <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
      <RecognitionMixPanel stats={stats} />
      <ReturnRhythmPanel stats={stats} buckets={buckets} />
    </div>
  </section>;
}
