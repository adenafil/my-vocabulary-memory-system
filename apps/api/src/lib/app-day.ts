/**
 * The product's calendar runs on Jakarta time. Every daily bucket — activity,
 * review goal, same-day leakage — uses this zone so "today" means the same
 * thing in the database and in the interface.
 */
export const APP_TIME_ZONE = "Asia/Jakarta";

/** WIB is UTC+7 year-round (no daylight saving), so day arithmetic is a constant offset. */
export const APP_UTC_OFFSET_MS = 7 * 60 * 60 * 1_000;

export const DAY_MS = 24 * 60 * 60 * 1_000;

/** The instant of the most recent 00:00 WIB. */
export function startOfAppDay(date: Date): Date {
  const shifted = new Date(date.getTime() + APP_UTC_OFFSET_MS);
  return new Date(
    Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) - APP_UTC_OFFSET_MS,
  );
}

/** The WIB calendar date as `YYYY-MM-DD`. */
export function toAppDateString(date: Date): string {
  return new Date(date.getTime() + APP_UTC_OFFSET_MS).toISOString().slice(0, 10);
}

/** The instant of 00:00 WIB on a `YYYY-MM-DD` calendar date. */
export function startOfAppDate(date: string): Date {
  return new Date(`${date}T00:00:00+07:00`);
}

/**
 * The instant of 00:00 WIB on the Monday of the week containing `date`.
 * Weeks run Monday–Sunday, matching how the recap labels its days.
 */
export function startOfAppWeek(date: Date): Date {
  const dayStart = startOfAppDay(date);
  const shifted = new Date(dayStart.getTime() + APP_UTC_OFFSET_MS);
  const daysSinceMonday = (shifted.getUTCDay() + 6) % 7;
  return new Date(dayStart.getTime() - daysSinceMonday * DAY_MS);
}
