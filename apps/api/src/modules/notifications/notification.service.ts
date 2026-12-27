import { AppError } from "../../http/errors";
import { APP_UTC_OFFSET_MS, DAY_MS, startOfAppDay, toAppDateString } from "../../lib/app-day";
import { markdownToPlainText } from "../../lib/markdown";
import type { PreferenceRepository } from "../preferences/preference.repository";
import type { ReviewUnavailableReason, ReviewService } from "../reviews/review.service";
import type {
  NotificationRepository,
  NotificationSettings,
  NotificationSettingsChanges,
} from "./notification.repository";
import type { PauseNotificationsInput, SubscribeNotificationInput, UpdateNotificationSettingsInput } from "./notification.schemas";
import type { PushSender } from "./push-sender";

/** The candidate as the review endpoint serializes it (presigned image URLs included). */
type ReviewCandidate = NonNullable<Awaited<ReturnType<ReviewService["next"]>>["candidate"]>;

const MAX_SUBSCRIPTIONS = 10;
const TITLE_MAX = 120;
const BODY_MAX = 180;
const MEANING_MAX = 800;

export type NotificationSubscriptionSummary = {
  id: string;
  endpoint: string;
  label: string | null;
  userAgent: string | null;
  enabled: boolean;
  createdAt: string;
  lastSuccessAt: string | null;
  failureCount: number;
};

export type NotificationRunState =
  | "unsupported"
  | "disabled"
  | "no_device"
  | "paused"
  | "quiet"
  | "active"
  | "caught_up_today"
  | "resting"
  | "nothing_to_review";

export type NotificationState = {
  supported: boolean;
  vapidPublicKey: string | null;
  settings: {
    enabled: boolean;
    intervalMinutes: number;
    reviewIntervalDays: number;
    quietHours: { start: number; end: number } | null;
    showImage: boolean;
    vagueNotifications: boolean;
    pausedUntil: string | null;
    lastSentAt: string | null;
  };
  subscriptions: NotificationSubscriptionSummary[];
  status: {
    state: NotificationRunState;
    reason: ReviewUnavailableReason | null;
    nextSendAt: string | null;
    eligible: number;
    servedToday: number;
    todayReviews: number;
    neverReviewed: number;
  };
};

export type NotificationTickResult = {
  claimed: number;
  sent: number;
  failed: number;
  skipped: number;
};

type QuietHours = { start: number; end: number };

export type NotificationServiceDependencies = {
  repository: NotificationRepository;
  reviewService: Pick<ReviewService, "next" | "progress">;
  preferences: Pick<PreferenceRepository, "get">;
  pushSender: PushSender | null;
  vapidPublicKey: string | null;
  now?: () => Date;
};

function truncate(value: string, max: number): string {
  const trimmed = value.trim();
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

function quietHoursOf(settings: NotificationSettings): QuietHours | null {
  if (settings.quietHoursStart === null || settings.quietHoursEnd === null) return null;
  return { start: settings.quietHoursStart, end: settings.quietHoursEnd };
}

/** Minutes since midnight in the product's WIB calendar. */
export function wibMinutes(date: Date): number {
  const shifted = new Date(date.getTime() + APP_UTC_OFFSET_MS);
  return shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
}

export function isQuietAt(date: Date, quiet: QuietHours | null): boolean {
  if (!quiet || quiet.start === quiet.end) return false;
  const minutes = wibMinutes(date);
  return quiet.start < quiet.end
    ? minutes >= quiet.start && minutes < quiet.end
    : minutes >= quiet.start || minutes < quiet.end;
}

/** The next instant the quiet window ends, in WIB. */
export function quietEndAt(date: Date, quiet: QuietHours): Date {
  const dayStart = startOfAppDay(date);
  let end = new Date(dayStart.getTime() + quiet.end * 60_000);
  if (end.getTime() <= date.getTime()) end = new Date(end.getTime() + DAY_MS);
  return end;
}

function advancePastQuiet(date: Date, quiet: QuietHours | null): Date {
  return isQuietAt(date, quiet) ? quietEndAt(date, quiet!) : date;
}

function nextSessionStart(date: Date): Date {
  return new Date(startOfAppDay(date).getTime() + DAY_MS);
}

function summaryOf(record: Awaited<ReturnType<NotificationRepository["listSubscriptions"]>>[number]): NotificationSubscriptionSummary {
  return {
    id: record.id,
    endpoint: record.endpoint,
    label: record.label,
    userAgent: record.userAgent,
    enabled: record.enabled,
    createdAt: record.createdAt.toISOString(),
    lastSuccessAt: record.lastSuccessAt?.toISOString() ?? null,
    failureCount: record.failureCount,
  };
}

function frameOf(candidate: ReviewCandidate) {
  const frameId = candidate.encounter.frameId;
  if (!frameId) return null;
  return candidate.encounter.capture.frames.find((frame) => frame.id === frameId) ?? null;
}

function sourceOf(candidate: ReviewCandidate): string | null {
  const capture = candidate.encounter.capture;
  const parts = [capture.sourceTitle, capture.sourceDetail].filter((part): part is string => Boolean(part?.trim()));
  if (parts.length > 0) return parts.join(" · ");
  return capture.sourceType?.trim() || null;
}

function contextOf(candidate: ReviewCandidate): string | null {
  const capture = candidate.encounter.capture;
  const context = markdownToPlainText(
    candidate.encounter.threadItem?.text?.trim()
      || frameOf(candidate)?.contextText?.trim()
      || capture.contextText?.trim()
      || "",
  );
  if (context) return context;
  return capture.kind === "text" ? capture.textContent?.trim() || null : null;
}

export type ReviewCardPayload = {
  type: "review-card";
  deliveryId: string;
  sentOn: string;
  termId: string;
  encounterId: string;
  title: string;
  body: string;
  meaning: string;
  image: string | null;
  url: string;
  tag: string;
  vague: boolean;
};

export function buildReviewCardPayload(input: {
  candidate: ReviewCandidate;
  settings: NotificationSettings;
  deliveryId: string;
  sentOn: string;
}): ReviewCardPayload {
  const { candidate, settings, deliveryId, sentOn } = input;
  const term = candidate.term;
  const title = truncate(
    term.partOfSpeech?.trim() ? `${term.canonicalForm} · ${term.partOfSpeech}` : term.canonicalForm,
    TITLE_MAX,
  );
  const source = sourceOf(candidate);
  const context = contextOf(candidate);
  const body = truncate(
    source && context ? `${source} — ${context}` : source || context || "From your archive",
    BODY_MAX,
  );
  const meaning = truncate(
    markdownToPlainText(candidate.encounter.meaningInContext?.trim() || "") || "No contextual meaning was recorded.",
    MEANING_MAX,
  );
  return {
    type: "review-card",
    deliveryId,
    sentOn,
    termId: term.id,
    encounterId: candidate.encounter.id,
    title: settings.vagueNotifications ? "Wordkeep" : title,
    body: settings.vagueNotifications ? "A word from your archive is waiting." : body,
    meaning,
    image: settings.showImage && !settings.vagueNotifications
      ? frameOf(candidate)?.imageUrl ?? candidate.encounter.capture.imageUrl
      : null,
    url: `/review/quick/${term.id}/${candidate.encounter.id}`,
    tag: "wordkeep-review",
    vague: settings.vagueNotifications,
  };
}

function testPayload(): string {
  return JSON.stringify({
    type: "test",
    title: "Wordkeep",
    body: "Review cards are ready on this device.",
    url: "/review",
    tag: "wordkeep-test",
  });
}

export class NotificationService {
  private readonly now: () => Date;

  constructor(private readonly dependencies: NotificationServiceDependencies) {
    this.now = dependencies.now ?? (() => new Date());
  }

  private get supported(): boolean {
    return this.dependencies.pushSender !== null && this.dependencies.vapidPublicKey !== null;
  }

  async getState(userId: string): Promise<NotificationState> {
    const now = this.now();
    const [settings, subscriptions, preferences] = await Promise.all([
      this.dependencies.repository.getSettings(userId),
      this.dependencies.repository.listSubscriptions(userId),
      this.dependencies.preferences.get(userId),
    ]);
    const quiet = quietHoursOf(settings);
    const paused = settings.pausedUntil !== null && settings.pausedUntil.getTime() > now.getTime();
    const quietNow = isQuietAt(now, quiet);
    const enabledSubscriptions = subscriptions.filter((subscription) => subscription.enabled);
    const servedOn = toAppDateString(now);
    const [progress, servedToday] = await Promise.all([
      this.dependencies.reviewService.progress(preferences.reviewDailyGoal, preferences.reviewIntervalDays, now),
      this.dependencies.repository.servedCountOn(userId, servedOn),
    ]);

    let state: NotificationRunState;
    let reason: ReviewUnavailableReason | null = null;
    let nextSendAt: string | null = null;
    if (!this.supported) {
      state = "unsupported";
    } else if (!settings.enabled) {
      state = "disabled";
    } else if (enabledSubscriptions.length === 0) {
      state = "no_device";
    } else if (paused) {
      state = "paused";
      nextSendAt = settings.pausedUntil?.toISOString() ?? null;
    } else if (quietNow) {
      state = "quiet";
      nextSendAt = quiet ? quietEndAt(now, quiet).toISOString() : null;
    } else {
      const servedTermIds = await this.dependencies.repository.servedTermIdsOn(userId, servedOn);
      const next = await this.dependencies.reviewService.next(
        { excludedTermIds: servedTermIds },
        preferences.reviewIntervalDays,
      );
      reason = next.reason;
      if (next.candidate) {
        state = "active";
      } else if (next.reason === "all_seen") {
        state = "caught_up_today";
      } else if (next.reason === "all_recent") {
        state = "resting";
      } else {
        state = "nothing_to_review";
      }
      nextSendAt = this.nextSendAt(settings, quiet, now, state);
    }

    return {
      supported: this.supported,
      vapidPublicKey: this.dependencies.vapidPublicKey,
      settings: {
        enabled: settings.enabled,
        intervalMinutes: settings.intervalMinutes,
        reviewIntervalDays: preferences.reviewIntervalDays,
        quietHours: quiet,
        showImage: settings.showImage,
        vagueNotifications: settings.vagueNotifications,
        pausedUntil: settings.pausedUntil?.toISOString() ?? null,
        lastSentAt: settings.lastSentAt?.toISOString() ?? null,
      },
      subscriptions: subscriptions.map(summaryOf),
      status: {
        state,
        reason,
        nextSendAt,
        eligible: progress.eligible,
        servedToday,
        todayReviews: progress.today,
        neverReviewed: progress.neverReviewed,
      },
    };
  }

  async updateSettings(userId: string, input: UpdateNotificationSettingsInput): Promise<NotificationState> {
    if (input.enabled === true && !this.supported) {
      throw new AppError(
        "NOTIFICATIONS_UNAVAILABLE",
        "Review cards are not configured on this server.",
        503,
      );
    }
    const changes: NotificationSettingsChanges = {};
    if (input.enabled !== undefined) changes.enabled = input.enabled;
    if (input.intervalMinutes !== undefined) changes.intervalMinutes = input.intervalMinutes;
    if (input.showImage !== undefined) changes.showImage = input.showImage;
    if (input.vagueNotifications !== undefined) changes.vagueNotifications = input.vagueNotifications;
    if (input.quietHours !== undefined) {
      changes.quietHoursStart = input.quietHours?.start ?? null;
      changes.quietHoursEnd = input.quietHours?.end ?? null;
    }
    if (input.pausedUntil !== undefined) {
      changes.pausedUntil = input.pausedUntil ? new Date(input.pausedUntil) : null;
    }
    if (Object.keys(changes).length > 0) {
      await this.dependencies.repository.updateSettings(userId, changes);
    }
    return this.getState(userId);
  }

  async subscribe(
    userId: string,
    input: SubscribeNotificationInput,
    userAgent: string | null,
  ): Promise<{ subscription: NotificationSubscriptionSummary }> {
    if (!this.supported) {
      throw new AppError("NOTIFICATIONS_UNAVAILABLE", "Review cards are not configured on this server.", 503);
    }
    const existing = await this.dependencies.repository.listSubscriptions(userId);
    const alreadyRegistered = existing.some((subscription) => subscription.endpoint === input.endpoint);
    if (!alreadyRegistered && existing.length >= MAX_SUBSCRIPTIONS) {
      throw new AppError(
        "TOO_MANY_DEVICES",
        "Too many devices are registered for review cards. Remove one first.",
        409,
      );
    }
    const record = await this.dependencies.repository.upsertSubscription({
      id: crypto.randomUUID(),
      userId,
      endpoint: input.endpoint,
      p256dh: input.keys.p256dh,
      auth: input.keys.auth,
      label: input.label ?? null,
      userAgent,
    });
    return { subscription: summaryOf(record) };
  }

  async unsubscribe(userId: string, endpoint: string): Promise<void> {
    await this.dependencies.repository.deleteSubscription(userId, endpoint);
  }

  async sendTest(userId: string): Promise<{ sent: number; failed: number }> {
    if (!this.dependencies.pushSender) {
      throw new AppError("NOTIFICATIONS_UNAVAILABLE", "Review cards are not configured on this server.", 503);
    }
    const subscriptions = await this.dependencies.repository.listSubscriptions(userId, { enabledOnly: true });
    if (subscriptions.length === 0) {
      throw new AppError("NO_PUSH_DEVICE", "No device is subscribed to review cards yet.", 409);
    }
    const payload = testPayload();
    const now = this.now();
    let sent = 0;
    let failed = 0;
    for (const subscription of subscriptions) {
      const result = await this.dependencies.pushSender.send(
        { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
        payload,
        { ttlSeconds: 300 },
      );
      if (result.ok) {
        sent += 1;
        await this.dependencies.repository.markSubscriptionSuccess(subscription.id, now);
      } else {
        failed += 1;
        await this.handleFailedSend(subscription.id, result.statusCode, now);
      }
    }
    if (sent === 0) {
      throw new AppError("PUSH_DELIVERY_FAILED", "The test notification could not be delivered.", 503);
    }
    return { sent, failed };
  }

  async pause(userId: string, input: PauseNotificationsInput): Promise<NotificationState> {
    await this.dependencies.repository.updateSettings(userId, {
      pausedUntil: input.until ? new Date(input.until) : null,
    });
    return this.getState(userId);
  }

  /**
   * One scheduler pass. Each user is claimed atomically before the push so
   * two instances can never send the same card twice.
   */
  async tick(now = this.now()): Promise<NotificationTickResult> {
    const result: NotificationTickResult = { claimed: 0, sent: 0, failed: 0, skipped: 0 };
    if (!this.dependencies.pushSender) return result;

    const settingsList = await this.dependencies.repository.listEnabledSettings();
    for (const loaded of settingsList) {
      const quiet = quietHoursOf(loaded);
      if (isQuietAt(now, quiet)) {
        result.skipped += 1;
        continue;
      }
      if (loaded.pausedUntil !== null && loaded.pausedUntil.getTime() > now.getTime()) {
        result.skipped += 1;
        continue;
      }
      const cutoff = new Date(now.getTime() - loaded.intervalMinutes * 60_000);
      const settings = await this.dependencies.repository.claimDueSettings(loaded.userId, { now, cutoff });
      if (!settings) continue;
      result.claimed += 1;

      const subscriptions = await this.dependencies.repository.listSubscriptions(settings.userId, { enabledOnly: true });
      if (subscriptions.length === 0) {
        result.skipped += 1;
        continue;
      }

      const sentOn = toAppDateString(now);
      const [servedTermIds, preferences] = await Promise.all([
        this.dependencies.repository.servedTermIdsOn(settings.userId, sentOn),
        this.dependencies.preferences.get(settings.userId),
      ]);
      const next = await this.dependencies.reviewService.next(
        { excludedTermIds: servedTermIds },
        preferences.reviewIntervalDays,
      );
      if (!next.candidate) {
        result.skipped += 1;
        continue;
      }

      const deliveryId = crypto.randomUUID();
      const payload = JSON.stringify(buildReviewCardPayload({
        candidate: next.candidate,
        settings,
        deliveryId,
        sentOn,
      }));
      let sent = 0;
      let failed = 0;
      for (const subscription of subscriptions) {
        const sendResult = await this.dependencies.pushSender.send(
          { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
          payload,
          { ttlSeconds: Math.max(60, settings.intervalMinutes * 60) },
        );
        if (sendResult.ok) {
          sent += 1;
          await this.dependencies.repository.markSubscriptionSuccess(subscription.id, now);
        } else {
          failed += 1;
          await this.handleFailedSend(subscription.id, sendResult.statusCode, now);
        }
      }
      result.sent += sent;
      result.failed += failed;
      if (sent > 0) {
        await this.dependencies.repository.recordDelivery({
          id: deliveryId,
          userId: settings.userId,
          termId: next.candidate.term.id,
          encounterId: next.candidate.encounter.id,
          sentAt: now,
          sentOn,
        });
        await this.dependencies.repository.markSent(settings.userId, now);
      }
    }
    return result;
  }

  private async handleFailedSend(subscriptionId: string, statusCode: number | undefined, now: Date): Promise<void> {
    // 404/410 mean the browser dropped the subscription; keep the row out of
    // the way so every later card does not retry a dead endpoint.
    if (statusCode === 404 || statusCode === 410) {
      await this.dependencies.repository.deleteSubscriptionById(subscriptionId);
      return;
    }
    await this.dependencies.repository.markSubscriptionFailure(subscriptionId, now);
  }

  private nextSendAt(
    settings: NotificationSettings,
    quiet: QuietHours | null,
    now: Date,
    state: NotificationRunState,
  ): string | null {
    if (!settings.enabled) return null;
    if (state === "resting" || state === "nothing_to_review" || state === "unsupported" || state === "no_device") {
      return null;
    }
    if (state === "caught_up_today") {
      return advancePastQuiet(nextSessionStart(now), quiet).toISOString();
    }
    let candidate = new Date(Math.max(
      now.getTime(),
      (settings.lastAttemptAt?.getTime() ?? now.getTime()) + settings.intervalMinutes * 60_000,
    ));
    if (settings.pausedUntil && settings.pausedUntil.getTime() > candidate.getTime()) {
      candidate = settings.pausedUntil;
    }
    return advancePastQuiet(candidate, quiet).toISOString();
  }
}
