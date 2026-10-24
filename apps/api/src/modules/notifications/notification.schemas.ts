import { z } from "zod";

const minuteOfDay = z.number().int().min(0).max(1_439);

export const notificationQuietHoursSchema = z
  .strictObject({
    /** Minutes since midnight WIB. */
    start: minuteOfDay,
    end: minuteOfDay,
  })
  .refine((value) => value.start !== value.end, {
    message: "Quiet hours must have different start and end times.",
    path: ["end"],
  });

export const updateNotificationSettingsSchema = z.strictObject({
  enabled: z.boolean().optional(),
  intervalMinutes: z.number().int().min(5).max(60).optional(),
  quietHours: notificationQuietHoursSchema.nullable().optional(),
  showImage: z.boolean().optional(),
  vagueNotifications: z.boolean().optional(),
  pausedUntil: z.iso.datetime({ offset: true }).nullable().optional(),
});

export const subscribeNotificationSchema = z.strictObject({
  endpoint: z
    .url()
    .max(2_048)
    .refine((value) => value.startsWith("https://"), {
      message: "Push endpoints must use HTTPS.",
    }),
  keys: z.strictObject({
    p256dh: z.string().min(1).max(512),
    auth: z.string().min(1).max(512),
  }),
  label: z.string().trim().max(80).optional(),
});

export const unsubscribeNotificationSchema = z.strictObject({
  endpoint: z.url().max(2_048),
});

export const pauseNotificationsSchema = z.strictObject({
  until: z.iso.datetime({ offset: true }).nullable(),
});

export type UpdateNotificationSettingsInput = z.infer<typeof updateNotificationSettingsSchema>;
export type SubscribeNotificationInput = z.infer<typeof subscribeNotificationSchema>;
export type PauseNotificationsInput = z.infer<typeof pauseNotificationsSchema>;
