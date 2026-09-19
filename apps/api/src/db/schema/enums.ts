import { pgEnum } from "drizzle-orm/pg-core";

export const captureStatusValues = ["inbox", "in_progress", "curated", "archived"] as const;
export const recognitionValues = ["unknown", "familiar", "uncertain", "known"] as const;

export const captureStatusEnum = pgEnum("capture_status", captureStatusValues);
export const recognitionEnum = pgEnum("recognition", recognitionValues);
