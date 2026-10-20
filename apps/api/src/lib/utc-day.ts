/** UTC day boundaries keep every activity bucket comparable across services. */
export const DAY_MS = 24 * 60 * 60 * 1_000;

export function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

export function toUtcDateString(date: Date): string {
  return date.toISOString().slice(0, 10);
}
