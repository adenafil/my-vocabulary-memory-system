import { Fragment, useEffect, useRef, useState, type CSSProperties } from "react";
import type { StatsActivityDay } from "@/types/api";
import { formatCalendarDate } from "@/lib/utils";

// The chart is built from UTC calendar dates, so label them in UTC too. Using
// Intl keeps the abbreviations in the reader's own language and format.
const monthFormat = new Intl.DateTimeFormat(undefined, { month: "short", timeZone: "UTC" });
const weekdayFormat = new Intl.DateTimeFormat(undefined, { weekday: "short", timeZone: "UTC" });
const MONTHS = Array.from({ length: 12 }, (_, month) => monthFormat.format(new Date(Date.UTC(2024, month, 1))));
// 2024-01-07 was a Sunday, which gives a stable index for 0–6.
const WEEKDAYS = Array.from({ length: 7 }, (_, day) => weekdayFormat.format(new Date(Date.UTC(2024, 0, 7 + day))));
const ROW_LABELS: Record<number, string> = { 1: WEEKDAYS[1]!, 3: WEEKDAYS[3]!, 5: WEEKDAYS[5]! };

function dayOfWeek(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

function monthIndex(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCMonth();
}

function buildWeeks(buckets: StatsActivityDay[]): Array<Array<StatsActivityDay | null>> {
  const weeks: Array<Array<StatsActivityDay | null>> = [];
  if (buckets.length === 0) return weeks;
  let column: Array<StatsActivityDay | null> = [];
  for (let pad = 0; pad < dayOfWeek(buckets[0]!.date); pad += 1) column.push(null);
  for (const bucket of buckets) {
    column.push(bucket);
    if (column.length === 7) {
      weeks.push(column);
      column = [];
    }
  }
  if (column.length > 0) {
    while (column.length < 7) column.push(null);
    weeks.push(column);
  }
  return weeks;
}

/** Contiguous week columns grouped by the year of their first recorded day. */
function yearRuns(weeks: Array<Array<StatsActivityDay | null>>): Array<{ year: number; count: number }> {
  const runs: Array<{ year: number; count: number }> = [];
  for (const column of weeks) {
    const firstDay = column.find((day) => day !== null);
    if (!firstDay) continue;
    const year = Number(firstDay.date.slice(0, 4));
    const last = runs.at(-1);
    if (last?.year === year) last.count += 1;
    else runs.push({ year, count: 1 });
  }
  return runs;
}

function intensity(total: number, max: number): 0 | 1 | 2 | 3 | 4 {
  if (total <= 0 || max <= 0) return 0;
  return Math.min(4, Math.ceil((total / max) * 4)) as 0 | 1 | 2 | 3 | 4;
}

function totalOf(bucket: StatsActivityDay): number {
  return bucket.captures + bucket.curated + bucket.terms + bucket.encounters + bucket.reviews;
}

function dateOf(bucket: StatsActivityDay): string {
  return formatCalendarDate(bucket.date);
}

function describe(bucket: StatsActivityDay): string {
  const total = totalOf(bucket);
  const date = dateOf(bucket);
  if (total === 0) return `No activity on ${date}`;
  return `${date}: ${total} event${total === 1 ? "" : "s"} (${bucket.captures} captures · ${bucket.curated} curated · ${bucket.terms} terms · ${bucket.encounters} encounters · ${bucket.reviews} reviews)`;
}

type CellInteraction = {
  selectedDate: string | null;
  focusDate: string | null;
  setRef: (date: string, element: HTMLButtonElement | null) => void;
  select: (day: StatsActivityDay) => void;
  preview: (day: StatsActivityDay | null) => void;
  moveFocus: (date: string, key: string) => void;
};

function DayCell({ day, max, interaction }: { day: StatsActivityDay; max: number; interaction: CellInteraction }) {
  const selected = interaction.selectedDate === day.date;
  const level = intensity(totalOf(day), max);
  return <button
    ref={(element) => interaction.setRef(day.date, element)}
    type="button"
    aria-label={describe(day)}
    aria-pressed={selected}
    tabIndex={interaction.focusDate === day.date ? 0 : -1}
    data-level={level}
    className={`activity-heatmap-cell block h-full min-h-[18px] w-full touch-manipulation rounded-[4px] border border-ink/40 outline-none transition-[box-shadow,transform] hover:ring-2 hover:ring-ring/70 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background active:scale-90 sm:min-h-5 ${selected ? "ring-2 ring-ring ring-offset-1 ring-offset-background" : ""}`}
    onClick={() => interaction.select(day)}
    onMouseEnter={() => interaction.preview(day)}
    onMouseLeave={() => interaction.preview(null)}
    onFocus={() => interaction.preview(day)}
    onBlur={() => interaction.preview(null)}
    onKeyDown={(event) => {
      if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      interaction.moveFocus(day.date, event.key);
    }}
  />;
}

function ActivityDetails({ day }: { day: StatsActivityDay | null }) {
  return <div role="status" className="mb-3 min-h-[58px] border-y-2 border-ink/60 py-2.5" aria-live="polite" aria-atomic="true">
    {day
      ? <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
        <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em]"><span className="text-foreground">{dateOf(day)}</span> · {totalOf(day)} event{totalOf(day) === 1 ? "" : "s"}</p>
        <p className="text-xs leading-relaxed text-muted-foreground">{day.captures} captures · {day.curated} curated · {day.terms} terms · {day.encounters} encounters · {day.reviews} reviews</p>
      </div>
      : <div>
        <p className="font-mono text-[0.6875rem] font-bold uppercase tracking-[0.12em]">Select a day for details</p>
        <p className="mt-1 text-xs text-muted-foreground">Tap a square, or use arrow keys when the chart is focused.</p>
      </div>}
  </div>;
}

/** Seven days render as one horizontal strip instead of a single week column. */
function WeekStrip({ buckets, max, interaction }: { buckets: StatsActivityDay[]; max: number; interaction: CellInteraction }) {
  return <ol aria-label="Daily activity" className="flex gap-1.5">
    {buckets.map((bucket) => <li key={bucket.date} className="min-w-0 flex-1">
      <p aria-hidden="true" className="h-4 truncate text-center font-mono text-[0.6875rem] leading-none text-muted-foreground">{WEEKDAYS[dayOfWeek(bucket.date)]}</p>
      <div className="mt-1"><div className="h-10 w-full"><DayCell day={bucket} max={max} interaction={interaction} /></div></div>
    </li>)}
  </ol>;
}

/** Thirty days and a full year share one fluid week grid: every week column
 *  stretches to fill the container, so no space is left unused. On narrow
 *  screens the columns keep a minimum width and scroll horizontally. */
function MonthYearGrid({ buckets, max, interaction }: { buckets: StatsActivityDay[]; max: number; interaction: CellInteraction }) {
  const weeks = buildWeeks(buckets);
  const years = yearRuns(weeks);
  let lastMonth = -1;
  const monthLabels = weeks.map((column) => {
    const firstDay = column.find((day) => day !== null);
    if (!firstDay) return "";
    const month = monthIndex(firstDay.date);
    const label = month !== lastMonth ? MONTHS[month] : "";
    lastMonth = month;
    return label;
  });

  return <div className="overflow-x-auto pb-1">
    <ol aria-label="Daily activity" className="activity-heatmap-grid grid min-w-full gap-1" style={{ "--activity-week-count": weeks.length } as CSSProperties}>
      {years.length > 1 && <>
        <span aria-hidden="true" />
        {years.map((run) => <span aria-hidden="true" key={run.year} style={{ gridColumn: `span ${run.count}` }} className="h-4 whitespace-nowrap border-l-2 border-ink/20 pl-1 font-mono text-[0.6875rem] font-bold leading-none text-muted-foreground">{run.year}</span>)}
      </>}
      <span aria-hidden="true" />
      {monthLabels.map((label, index) => <span aria-hidden="true" key={index} className="h-4 truncate font-mono text-[0.6875rem] leading-none text-muted-foreground">{label}</span>)}
      {[0, 1, 2, 3, 4, 5, 6].map((row) => <Fragment key={row}>
        <span aria-hidden="true" className="grid h-[18px] items-center font-mono text-[0.6875rem] leading-none text-muted-foreground sm:h-5">{ROW_LABELS[row] ?? ""}</span>
        {weeks.map((column, columnIndex) => {
          const day = column[row] ?? null;
          return day === null
            ? <span aria-hidden="true" key={`${columnIndex}-${row}`} />
            : <DayCell key={day.date} day={day} max={max} interaction={interaction} />;
        })}
      </Fragment>)}
    </ol>
  </div>;
}

export function ActivityHeatmap({ buckets, days, rangeKey }: { buckets: StatsActivityDay[]; days: number; rangeKey?: string }) {
  const max = Math.max(0, ...buckets.map(totalOf));
  const latestDate = buckets.at(-1)?.date ?? null;
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [previewDate, setPreviewDate] = useState<string | null>(null);
  const [focusDate, setFocusDate] = useState<string | null>(latestDate);
  const cellRefs = useRef(new Map<string, HTMLButtonElement>());
  const resetKey = rangeKey ?? String(days);

  useEffect(() => {
    setSelectedDate(null);
    setPreviewDate(null);
    setFocusDate(latestDate);
  }, [resetKey, latestDate]);

  const dayByDate = new Map(buckets.map((bucket) => [bucket.date, bucket]));
  const activeDay = (previewDate ? dayByDate.get(previewDate) : undefined) ?? (selectedDate ? dayByDate.get(selectedDate) : undefined) ?? null;
  const interaction: CellInteraction = {
    selectedDate,
    focusDate,
    setRef: (date, element) => {
      if (element) cellRefs.current.set(date, element);
      else cellRefs.current.delete(date);
    },
    select: (day) => {
      setSelectedDate(day.date);
      setFocusDate(day.date);
    },
    preview: (day) => setPreviewDate(day?.date ?? null),
    moveFocus: (date, key) => {
      const index = buckets.findIndex((bucket) => bucket.date === date);
      if (index < 0) return;
      const gridDelta = key === "ArrowLeft" ? -7 : key === "ArrowRight" ? 7 : key === "ArrowUp" ? -1 : 1;
      const stripDelta = key === "ArrowLeft" || key === "ArrowUp" ? -1 : 1;
      const nextIndex = key === "Home" ? 0 : key === "End" ? buckets.length - 1 : index + (days <= 10 ? stripDelta : gridDelta);
      const nextDay = buckets[nextIndex];
      if (!nextDay) return;
      setFocusDate(nextDay.date);
      window.requestAnimationFrame(() => cellRefs.current.get(nextDay.date)?.focus());
    },
  };

  return <div>
    <ActivityDetails day={activeDay} />
    {days <= 10
      ? <WeekStrip buckets={buckets} max={max} interaction={interaction} />
      : <MonthYearGrid buckets={buckets} max={max} interaction={interaction} />}
    <div className="mt-3 flex items-center justify-end gap-1.5 font-mono text-[0.6875rem] uppercase tracking-wider text-muted-foreground">
      <span>Less</span>
      {[0, 1, 2, 3, 4].map((level) => <span key={level} data-level={level} aria-hidden="true" className="activity-heatmap-swatch size-3 rounded-[4px] border border-ink/40" />)}
      <span>More</span>
    </div>
  </div>;
}
