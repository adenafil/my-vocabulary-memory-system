import { pgEnum } from "drizzle-orm/pg-core";

export const captureStatusValues = ["inbox", "in_progress", "curated", "archived"] as const;
export const captureKindValues = ["image", "text"] as const;
export const recognitionValues = ["unknown", "familiar", "uncertain", "known"] as const;

export const captureStatusEnum = pgEnum("capture_status", captureStatusValues);
export const captureKindEnum = pgEnum("capture_kind", captureKindValues);
export const recognitionEnum = pgEnum("recognition", recognitionValues);
