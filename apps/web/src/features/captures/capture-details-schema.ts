import { z } from "zod";
import { parseSubtitleTimecode } from "@/lib/utils";

export const captureDetailsSchema = z.object({
  textContent: z.string().max(10_000),
  contextText: z.string().max(10_000),
  translation: z.string().max(10_000),
  personalNote: z.string().max(10_000),
  sourceType: z.string().max(100),
  sourceTitle: z.string().max(500),
  sourceDetail: z.string().max(1_000),
  sourceUrl: z.union([z.literal(""), z.url("Enter a valid URL.")]),
  encounteredAt: z.string(),
  subtitleStart: z.string().max(20),
  subtitleEnd: z.string().max(20),
}).superRefine((values, context) => {
  if (!values.subtitleStart.trim() && !values.subtitleEnd.trim()) return;
  const startMs = parseSubtitleTimecode(values.subtitleStart);
  const endMs = parseSubtitleTimecode(values.subtitleEnd);
  if (startMs === null) {
    context.addIssue({
      code: "custom",
      path: ["subtitleStart"],
      message: values.subtitleStart.trim() ? "Use HH:MM:SS or HH:MM:SS.mmm." : "Enter the cue start.",
    });
  }
  if (endMs === null) {
    context.addIssue({
      code: "custom",
      path: ["subtitleEnd"],
      message: values.subtitleEnd.trim() ? "Use HH:MM:SS or HH:MM:SS.mmm." : "Enter the cue end.",
    });
  }
  if (startMs !== null && endMs !== null && endMs <= startMs) {
    context.addIssue({
      code: "custom",
      path: ["subtitleEnd"],
      message: "The cue end must be after its start.",
    });
  }
});

export type CaptureDetailsValues = z.infer<typeof captureDetailsSchema>;
