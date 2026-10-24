import type { NotificationService, NotificationTickResult } from "./notification.service";

export type NotificationScheduler = {
  stop(): void;
  /** Runs one pass immediately; useful at boot and in tests. */
  tickNow(): Promise<NotificationTickResult | null>;
};

/**
 * Bun's in-process cron wakes every minute; per-user interval and quiet hours
 * decide whether that minute actually produces a card. The claim inside
 * `NotificationService.tick` makes overlapping instances safe.
 */
export function startNotificationScheduler(
  service: NotificationService | null,
  writeLog: (entry: string) => void = console.log,
): NotificationScheduler {
  let inFlight = false;
  let stopped = false;

  async function run(): Promise<NotificationTickResult | null> {
    if (!service || inFlight || stopped) return null;
    inFlight = true;
    try {
      const result = await service.tick();
      if (result.sent > 0 || result.failed > 0) {
        writeLog(`[notifications] claimed=${result.claimed} sent=${result.sent} failed=${result.failed} skipped=${result.skipped}`);
      }
      return result;
    } catch (error) {
      writeLog(`[notifications] tick failed: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    } finally {
      inFlight = false;
    }
  }

  if (!service) {
    return { stop: () => undefined, tickNow: async () => null };
  }

  const job = Bun.cron("*/1 * * * *", () => {
    void run();
  });
  job.unref();

  // Deliver anything already due as soon as the API comes up rather than
  // waiting for the next wall-clock minute.
  void run();

  return {
    stop: () => {
      stopped = true;
      job.stop();
    },
    tickNow: run,
  };
}
