import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { getPreferences, updatePreferences, type PreferenceChanges } from "./preference-api";

const PREFERENCE_QUERY_KEY = ["preferences"] as const;

export function usePreferences() {
  return useQuery({
    queryKey: PREFERENCE_QUERY_KEY,
    queryFn: getPreferences,
    staleTime: 60_000,
  });
}

/**
 * @param options.silent Skip the confirmation toast. The copy flow persists the
 * last MCP choice in the background and reports the copy itself.
 */
export function useUpdatePreferences(options: { silent?: boolean } = {}) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: PreferenceChanges) => updatePreferences(input),
    onSuccess: async (data, input) => {
      queryClient.setQueryData(PREFERENCE_QUERY_KEY, data);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["review-progress"] }),
        queryClient.invalidateQueries({ queryKey: ["stats-review-health"] }),
        queryClient.invalidateQueries({ queryKey: ["stats-learning"] }),
        queryClient.invalidateQueries({ queryKey: ["notifications"] }),
      ]);
      if (options.silent) return;
      if (input.reviewDailyGoal !== undefined) {
        toast.success(`Daily review goal set to ${data.reviewDailyGoal}.`);
      }
      if (input.reviewIntervalDays !== undefined) {
        toast.success(`Review spacing set to ${data.reviewIntervalDays} ${data.reviewIntervalDays === 1 ? "day" : "days"}.`);
      }
      if (input.defaultWorkspace !== undefined) {
        toast.success("Start page updated.");
      }
      if (input.aiPromptMcpName !== undefined) {
        toast.success(data.aiPromptMcpName ? "Dictionary MCP name saved." : "Dictionary MCP name cleared.");
      }
      if (input.aiPromptUseMcp !== undefined) {
        toast.success(data.aiPromptUseMcp ? "MCP lookup enabled by default." : "MCP lookup disabled by default.");
      }
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "The setting could not be saved."),
  });
}
