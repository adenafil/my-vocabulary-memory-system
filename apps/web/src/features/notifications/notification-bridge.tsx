import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { toast } from "sonner";

/**
 * A rating tapped on the lock screen is saved by the service worker. Mirror
 * that success into any open tab so the queue and counters do not go stale.
 */
export function NotificationBridge() {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: unknown; termId?: unknown; recognition?: unknown } | null;
      if (!data || data.type !== "wordkeep:review-saved") return;
      void queryClient.invalidateQueries({ queryKey: ["review-progress"] });
      void queryClient.invalidateQueries({ queryKey: ["stats-overview"] });
      void queryClient.invalidateQueries({ queryKey: ["stats-activity"] });
      void queryClient.invalidateQueries({ queryKey: ["stats-review-health"] });
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
      if (typeof data.termId === "string") {
        void queryClient.invalidateQueries({ queryKey: ["term-detail", data.termId] });
      }
      toast.success(`Review saved from your lock screen${typeof data.recognition === "string" ? ` — ${data.recognition}` : ""}.`, { id: `lock-screen-review-${typeof data.termId === "string" ? data.termId : "unknown"}` });
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, [queryClient]);

  return null;
}
