import { Fragment } from "react";
import type { StatsActivityDay } from "@/types/api";
import { formatDate } from "@/lib/utils";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const ROW_LABELS: Record<number, string> = { 1: "Mon", 3: "Wed", 5: "Fri" };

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

function intensity(total: number, max: number): 0 | 1 | 2 | 3 | 4 {
  if (total <= 0 || max <= 0) return 0;
  return Math.min(4, Math.ceil((total / max) * 4)) as 0 | 1 | 2 | 3 | 4;
}

const LEVEL_STYLES = ["bg-muted", "bg-primary/25", "bg-primary/50", "bg-primary/75", "bg-primary"] as const;

function totalOf(bucket: StatsActivityDay): number {
  return bucket.captures + bucket.curated + bucket.terms + bucket.encounters + bucket.reviews;
}

function describe(bucket: StatsActivityDay): string {
  const total = totalOf(bucket);
  const date = formatDate(bucket.date, { month: "short", day: "numeric", year: "numeric" });
  if (total === 0) return `No activity on ${date}`;
  return `${date}: ${total} event${total === 1 ? "" : "s"} (${bucket.captures} captures · ${bucket.curated} curated · ${bucket.terms} terms · ${bucket.encounters} encounters · ${bucket.reviews} reviews)`;
}

function DayCell({ day, max }: { day: StatsActivityDay; max: number }) {
  return <span role="img" aria-label={describe(day)} title={describe(day)} className={`h-full min-h-[18px] w-full rounded-[3px] border border-ink/25 sm:min-h-5 ${LEVEL_STYLES[intensity(totalOf(day), max)]}`} />;
}

/** Seven days render as one horizontal strip instead of a single week column. */
function WeekStrip({ buckets, max }: { buckets: StatsActivityDay[]; max: number }) {
  return <ol aria-label="Daily activity" className="flex gap-1.5">
    {buckets.map((bucket) => <li key={bucket.date} className="min-w-0 flex-1">
      <p aria-hidden="true" className="h-4 truncate text-center font-mono text-[10px] leading-none text-muted-foreground">{WEEKDAYS[dayOfWeek(bucket.date)]}</p>
      <div className="mt-1"><div className="h-10 w-full"><DayCell day={bucket} max={max} /></div></div>
    </li>)}
  </ol>;
}

/** Thirty days and a full year share one fluid week grid: every week column
 *  stretches to fill the container, so no space is left unused. On narrow
 *  screens the columns keep a minimum width and scroll horizontally. */
function MonthYearGrid({ buckets, max }: { buckets: StatsActivityDay[]; max: number }) {
  const weeks = buildWeeks(buckets);
  let lastMonth = -1;
  const monthLabels = weeks.map((column) => {
    const firstDay = column.find((day) => day !== null);
    const month = firstDay ? monthIndex(firstDay.date) : lastMonth;
    const label = month !== lastMonth && firstDay ? MONTHS[month] : "";
    if (firstDay) lastMonth = month;
    return label;
  });

  return <div className="overflow-x-auto pb-1">
    <ol aria-label="Daily activity" className="grid min-w-full gap-1" style={{ gridTemplateColumns: `1.75rem repeat(${weeks.length}, minmax(10px, 1fr))` }}>
      <span aria-hidden="true" />
      {monthLabels.map((label, index) => <span aria-hidden="true" key={index} className="h-4 truncate font-mono text-[10px] leading-none text-muted-foreground">{label}</span>)}
      {[0, 1, 2, 3, 4, 5, 6].map((row) => <Fragment key={row}>
        <span aria-hidden="true" className="grid h-[18px] items-center font-mono text-[10px] leading-none text-muted-foreground sm:h-5">{ROW_LABELS[row] ?? ""}</span>
        {weeks.map((column, columnIndex) => {
          const day = column[row] ?? null;
          return day === null
            ? <span aria-hidden="true" key={`${columnIndex}-${row}`} />
            : <DayCell key={day.date} day={day} max={max} />;
        })}
      </Fragment>)}
    </ol>
  </div>;
}

export function ActivityHeatmap({ buckets, days }: { buckets: StatsActivityDay[]; days: number }) {
  const max = Math.max(0, ...buckets.map(totalOf));

  return <div>
    {days <= 10
      ? <WeekStrip buckets={buckets} max={max} />
      : <MonthYearGrid buckets={buckets} max={max} />}
    <div className="mt-3 flex items-center justify-end gap-1.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
      <span>Less</span>
      {LEVEL_STYLES.map((style, level) => <span key={level} aria-hidden="true" className={`size-3 rounded-[3px] border border-ink/25 ${style}`} />)}
      <span>More</span>
    </div>
  </div>;
}
