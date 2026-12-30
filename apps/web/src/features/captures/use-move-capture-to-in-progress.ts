import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { Capture } from "@/types/api";
import { updateCapture } from "./capture-api";

/**
 * Moves one selected capture to In progress from the Inbox and Session
 * selection bars. The mutation refreshes every view that counts or lists
 * captures, then clears the selection through `onMoved`; a failed request
 * leaves the selection intact so the owner can retry.
 */
export function useMoveCaptureToInProgress(onMoved: () => void) {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (capture: Capture) => updateCapture(capture.id, { status: "in_progress" }),
    onSuccess: async (_data, capture) => {
      onMoved();
      await Promise.all([
        client.invalidateQueries({ queryKey: ["capture", capture.id] }),
        client.invalidateQueries({ queryKey: ["captures"] }),
        client.invalidateQueries({ queryKey: ["capture-counts"] }),
        client.invalidateQueries({ queryKey: ["sessions"] }),
        client.invalidateQueries({ queryKey: ["session-detail"] }),
        client.invalidateQueries({ queryKey: ["stats-activity"] }),
      ]);
      toast.success("Capture moved to in progress.");
    },
    onError: error => toast.error(error.message),
  });
}
