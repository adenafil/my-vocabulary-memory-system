import { z } from "zod";

export const statsTermsQuerySchema = z.strictObject({
  sort: z.enum(["frequent", "recent", "alpha", "random"]).default("frequent"),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  seed: z.string().trim().min(1).max(64).optional(),
  cursor: z.string().min(1).max(2048).optional(),
});

const MAX_ACTIVITY_DAYS = 3_660;

function isRealCalendarDate(value: string): boolean {
  const [year, month, day] = value.split("-").map(Number);
  if (year === undefined || month === undefined || day === undefined) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, { message: "Use the YYYY-MM-DD format." })
  .refine(isRealCalendarDate, { message: "Use a real calendar date." });

/**
 * Activity accepts either the original rolling windows (`days=7|30|365`) or
 * an explicit inclusive WIB date range (`start` + `end`). The explicit range
 * is what powers calendar years and custom multi-year selections.
 */
export const statsActivityQuerySchema = z.strictObject({
  days: z.coerce.number().int().optional(),
  start: isoDate.optional(),
  end: isoDate.optional(),
})
  .superRefine((value, context) => {
    const custom = value.start !== undefined || value.end !== undefined;
    if (custom) {
      if (value.days !== undefined) {
        context.addIssue({ code: "custom", message: "Use either days or start/end, not both.", path: ["days"] });
      }
      if (value.start === undefined || value.end === undefined) {
        context.addIssue({
          code: "custom",
          message: "Both start and end are required for a custom range.",
          path: [value.start === undefined ? "start" : "end"],
        });
        return;
      }
      if (value.start > value.end) {
        context.addIssue({ code: "custom", message: "The start date must be before the end date.", path: ["end"] });
        return;
      }
      const span = (Date.parse(value.end) - Date.parse(value.start)) / 86_400_000 + 1;
      if (span > MAX_ACTIVITY_DAYS) {
        context.addIssue({ code: "custom", message: "Choose a range of up to 10 years.", path: ["end"] });
      }
      return;
    }
    if (value.days !== undefined && value.days !== 7 && value.days !== 30 && value.days !== 365) {
      context.addIssue({ code: "custom", message: "Days must be 7, 30, or 365.", path: ["days"] });
    }
  })
  .transform((value) => value.days === undefined && value.start === undefined && value.end === undefined ? { ...value, days: 30 } : value);
