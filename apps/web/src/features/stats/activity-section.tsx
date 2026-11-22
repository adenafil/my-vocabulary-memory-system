import { CaretDown } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { ActivityHeatmap } from "@/features/stats/activity-heatmap";
import { StatsHint } from "@/features/stats/stats-hint";
import { getStatsActivity, getStatsActivityYears, type ActivityRangeInput } from "@/features/terms/term-api";
import { formatCalendarDate, todayInAppTimeZone } from "@/lib/utils";

type ActivityRange =
  | { kind: "days"; days: 7 | 30 | 365 }
  | { kind: "year"; year: number }
  | { kind: "custom"; start: string; end: string };

const PRESETS: Array<{ days: 7 | 30 | 365; label: string }> = [
  { days: 7, label: "7d" },
  { days: 30, label: "30d" },
  { days: 365, label: "1y" },
];

/** Keep the response small enough for a single scrolling heatmap. */
const MAX_CUSTOM_DAYS = 3_660;
const DAY_MS = 86_400_000;

function toQueryInput(range: ActivityRange): ActivityRangeInput {
  if (range.kind === "days") return { days: range.days };
  if (range.kind === "year") return { start: `${range.year}-01-01`, end: `${range.year}-12-31` };
  return { start: range.start, end: range.end };
}

function customRangeError(start: string, end: string, today: string): string | null {
  if (!start || !end) return "Choose both dates.";
  if (start > end) return "The start date must be before the end date.";
  if (end > today) return "The end date cannot be in the future.";
  if ((Date.parse(end) - Date.parse(start)) / DAY_MS + 1 > MAX_CUSTOM_DAYS) return "Choose a range of up to 10 years.";
  return null;
}

function rangePhrase(range: ActivityRange, startDate?: string, endDate?: string): string {
  if (range.kind === "days") return range.days === 365 ? "in the last 12 months" : `in the last ${range.days} days`;
  if (range.kind === "year") return `in ${range.year}`;
  if (!startDate || !endDate) return "in the selected range";
  if (startDate === endDate) return `on ${formatCalendarDate(startDate)}`;
  return `from ${formatCalendarDate(startDate)} to ${formatCalendarDate(endDate)}`;
}

export function ActivitySection() {
  const [range, setRange] = useState<ActivityRange>({ kind: "days", days: 365 });
  const [customOpen, setCustomOpen] = useState(false);
  const [draftStart, setDraftStart] = useState("");
  const [draftEnd, setDraftEnd] = useState("");
  const today = todayInAppTimeZone();

  const years = useQuery({ queryKey: ["stats-activity", "years"], queryFn: getStatsActivityYears, staleTime: 5 * 60_000 });
  const activity = useQuery({ queryKey: ["stats-activity", range], queryFn: () => getStatsActivity(toQueryInput(range)) });

  const choosePreset = (days: 7 | 30 | 365) => {
    setRange({ kind: "days", days });
    setCustomOpen(false);
  };

  const chooseYear = (value: string) => {
    const year = Number(value);
    if (!year) return;
    setRange({ kind: "year", year });
    setCustomOpen(false);
  };

  const toggleCustom = () => {
    if (customOpen) {
      setCustomOpen(false);
      return;
    }
    if (range.kind === "custom") {
      setDraftStart(range.start);
      setDraftEnd(range.end);
    } else if (activity.data) {
      setDraftStart(activity.data.startDate);
      setDraftEnd(activity.data.endDate);
    } else {
      setDraftStart("");
      setDraftEnd("");
    }
    setCustomOpen(true);
  };

  const error = customRangeError(draftStart, draftEnd, today);
  const applyCustom = () => {
    if (error) return;
    setRange({ kind: "custom", start: draftStart, end: draftEnd });
    setCustomOpen(false);
  };

  const phrase = rangePhrase(range, activity.data?.startDate, activity.data?.endDate);
  const data = activity.data;
  const total = data
    ? data.totals.captures + data.totals.curated + data.totals.terms + data.totals.encounters + data.totals.reviews
    : 0;

  return <section aria-label="Recent activity" className="mt-10 rounded-2xl border-2 border-ink bg-card p-5 shadow-hard">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h2 className="flex flex-wrap items-center gap-2 text-2xl font-black">Recent activity <StatsHint term="heatmap" /></h2>
        <p className="mt-1 max-w-xl text-sm text-muted-foreground">A quiet record of captures, curation, new terms, encounters, and reviews. Quiet days are normal.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1 rounded-full border-2 border-ink bg-background p-1 shadow-hard-sm" role="group" aria-label="Activity range">
          {PRESETS.map((preset) => {
            const active = range.kind === "days" && range.days === preset.days;
            return <Button key={preset.days} variant={active ? "default" : "ghost"} size="sm" className="rounded-full" onClick={() => choosePreset(preset.days)} aria-pressed={active}>{preset.label}</Button>;
          })}
        </div>
        <div className="relative">
          <select
            aria-label="Activity year"
            value={range.kind === "year" ? String(range.year) : ""}
            onChange={(event) => chooseYear(event.target.value)}
            disabled={years.isPending || (years.data?.years.length ?? 0) === 0}
            className={`min-h-9 appearance-none rounded-full border-2 border-ink pl-3 pr-8 font-mono text-xs font-bold uppercase tracking-wider shadow-hard-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 ${range.kind === "year" ? "bg-primary text-sticker-ink" : "bg-background"}`}
          >
            <option value="" disabled>Year</option>
            {(years.data?.years ?? []).map((year) => <option key={year} value={year}>{year}</option>)}
          </select>
          <CaretDown weight="bold" aria-hidden className="pointer-events-none absolute right-2 top-1/2 size-3.5 -translate-y-1/2" />
        </div>
        <Button variant={range.kind === "custom" ? "default" : "secondary"} size="sm" className="rounded-full" onClick={toggleCustom} aria-expanded={customOpen} aria-controls="activity-custom-range">Custom</Button>
      </div>
    </div>

    {customOpen && <div id="activity-custom-range" className="mt-4 rounded-xl border-2 border-dashed border-ink bg-muted/30 p-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1 space-y-1.5">
          <Label htmlFor="activity-start">From</Label>
          <Input id="activity-start" type="date" value={draftStart} max={today} onChange={(event) => setDraftStart(event.target.value)} />
        </div>
        <div className="min-w-0 flex-1 space-y-1.5">
          <Label htmlFor="activity-end">To</Label>
          <Input id="activity-end" type="date" value={draftEnd} max={today} onChange={(event) => setDraftEnd(event.target.value)} />
        </div>
        <Button onClick={applyCustom} disabled={Boolean(error)}>Apply</Button>
      </div>
      {error && (draftStart || draftEnd) ? <p role="alert" className="mt-2 text-sm font-semibold text-destructive">{error}</p> : null}
    </div>}

    {activity.isPending ? <Skeleton className="mt-5 h-40 rounded-2xl" />
      : activity.isError ? <Alert className="mt-5">{activity.error.message}</Alert>
        : !data ? <Skeleton className="mt-5 h-40 rounded-2xl" />
          : total === 0
            ? <p className="mt-5 rounded-2xl border-2 border-dashed border-ink bg-muted/40 p-6 text-center text-sm text-muted-foreground">No activity {phrase}. Captures, curation, new terms, encounters, and reviews will appear here.</p>
            : <>
              <p className="mt-5 font-mono text-[0.6875rem] font-bold uppercase tracking-[0.16em]">{total.toLocaleString()} recorded events {phrase}</p>
              <dl className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
                <div className="activity-total rounded-xl border-2 border-ink bg-sticker-yellow p-4 text-sticker-ink shadow-hard-sm"><dt className="flex items-center gap-1.5 font-mono text-[0.6875rem] font-bold uppercase tracking-[0.16em] text-current/80">Captures <StatsHint term="capture" /></dt><dd className="mt-1 text-3xl font-black">{data.totals.captures}</dd></div>
                <div className="activity-total rounded-xl border-2 border-ink bg-sticker-lime p-4 text-sticker-ink shadow-hard-sm"><dt className="flex items-center gap-1.5 font-mono text-[0.6875rem] font-bold uppercase tracking-[0.16em] text-current/80">Curated <StatsHint term="curated" /></dt><dd className="mt-1 text-3xl font-black">{data.totals.curated}</dd></div>
                <div className="activity-total rounded-xl border-2 border-ink bg-sticker-purple p-4 text-sticker-ink shadow-hard-sm"><dt className="flex items-center gap-1.5 font-mono text-[0.6875rem] font-bold uppercase tracking-[0.16em] text-current/80">New terms <StatsHint term="newTerm" /></dt><dd className="mt-1 text-3xl font-black">{data.totals.terms}</dd></div>
                <div className="activity-total rounded-xl border-2 border-ink bg-sticker-cyan p-4 text-sticker-ink shadow-hard-sm"><dt className="flex items-center gap-1.5 font-mono text-[0.6875rem] font-bold uppercase tracking-[0.16em] text-current/80">New encounters <StatsHint term="encounter" /></dt><dd className="mt-1 text-3xl font-black">{data.totals.encounters}</dd></div>
                <div className="activity-total rounded-xl border-2 border-ink bg-sticker-pink p-4 text-sticker-ink shadow-hard-sm"><dt className="flex items-center gap-1.5 font-mono text-[0.6875rem] font-bold uppercase tracking-[0.16em] text-current/80">Reviews <StatsHint term="review" /></dt><dd className="mt-1 text-3xl font-black">{data.totals.reviews}</dd></div>
              </dl>
              <div className="mt-5"><ActivityHeatmap buckets={data.buckets} days={data.days} rangeKey={`${data.startDate}:${data.endDate}`} /></div>
            </>}
  </section>;
}
