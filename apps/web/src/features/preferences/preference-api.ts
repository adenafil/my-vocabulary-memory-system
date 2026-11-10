import { api } from "@/lib/api-client";
import type { UserPreferences } from "@/types/api";

export type PreferenceChanges = Partial<
  Pick<UserPreferences, "defaultWorkspace" | "reviewDailyGoal" | "reviewIntervalDays" | "aiPromptMcpName" | "aiPromptUseMcp">
>;

export function getPreferences() {
  return api<UserPreferences>("/api/v1/me/preferences");
}

export function updatePreferences(input: PreferenceChanges) {
  return api<UserPreferences>("/api/v1/me/preferences", {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}
