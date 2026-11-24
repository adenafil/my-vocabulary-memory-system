import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import type { StickerTone } from "@/lib/tones";
import type { NotificationRunState, NotificationSettingsInput, NotificationState } from "@/types/api";
import {
  getNotificationState,
  pauseNotifications,
  sendTestNotification,
  updateNotificationSettings,
} from "./notification-api";
import {
  currentPushSubscription,
  getPushAvailability,
  repairRotatedSubscription,
  subscribeCurrentDevice,
  unsubscribeCurrentDevice,
} from "./push-client";

export const intervalOptions = [1, 5, 10, 15, 30, 60] as const;

export type ReviewCardsStatus = {
  label: string;
  detail: string;
  tone: StickerTone;
};

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

export function minutesToTime(minutes: number): string {
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

export function timeToMinutes(value: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

export function wibTime(iso: string | null): string | null {
  if (!iso) return null;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

function statusCopy(state: NotificationState): ReviewCardsStatus {
  const schedule = `every ${state.settings.intervalMinutes} min`;
  const next = wibTime(state.status.nextSendAt);
  const status: NotificationRunState = state.status.state;
  switch (status) {
    case "active":
      return {
        label: "On",
        detail: next ? `The next card is due around ${next} WIB, ${schedule}.` : `Cards are running ${schedule}.`,
        tone: "lime",
      };
    case "quiet":
      return {
        label: "Quiet hours",
        detail: next ? `Nothing will ring until ${next} WIB.` : "Quiet hours are active.",
        tone: "cyan",
      };
    case "paused":
      return {
        label: "Paused",
        detail: next ? `Cards resume at ${next} WIB.` : "Cards are paused.",
        tone: "yellow",
      };
    case "no_device":
      return {
        label: "No device",
        detail: "Register this device to start receiving cards.",
        tone: "pink",
      };
    case "caught_up_today":
      return {
        label: "Caught up",
        detail: next ? `Every waiting term has appeared today. The next card is due ${next} WIB.` : "Every waiting term has appeared today.",
        tone: "paper",
      };
    case "resting": {
      const days = state.settings.reviewIntervalDays;
      return {
        label: "Resting",
        detail: `Every waiting term is inside its ${days} ${days === 1 ? "day" : "days"} review spacing after a review.`,
        tone: "paper",
      };
    }
    case "nothing_to_review":
      return {
        label: "Waiting for terms",
        detail: "Link a term to a capture first — terms without encounters stay out of review.",
        tone: "paper",
      };
    case "unsupported":
      return {
        label: "Unavailable",
        detail: "The server does not have Web Push configured.",
        tone: "pink",
      };
    case "disabled":
      return { label: "Off", detail: "Review cards are not running.", tone: "paper" };
  }
}

/**
 * The account can be running while this particular browser is not registered.
 * The menu reports both: the account status and whether this device is on.
 */
export function deviceStatusCopy(
  state: NotificationState,
  localRegistered: boolean,
  deviceKnown: boolean,
): ReviewCardsStatus {
  if (!state.settings.enabled) {
    return { label: "Off", detail: "Review cards are off on every device.", tone: "paper" };
  }
  if (!deviceKnown) return statusCopy(state);
  if (!localRegistered) {
    const hasOtherDevices = state.subscriptions.some((subscription) => subscription.enabled);
    return {
      label: "This device off",
      detail: hasOtherDevices
        ? "Cards are still on for your other devices."
        : "No device is registered for review cards yet.",
      tone: "pink",
    };
  }
  // A just-registered device can briefly outrun the server's status snapshot.
  if (state.status.state === "no_device") {
    return {
      label: "On",
      detail: "This device is registered. The scheduler has not confirmed it yet.",
      tone: "lime",
    };
  }
  return statusCopy(state);
}

export function useReviewCards() {
  const queryClient = useQueryClient();
  const stateQuery = useQuery({
    queryKey: ["notifications"],
    queryFn: getNotificationState,
    staleTime: 15_000,
    refetchInterval: 60_000,
  });
  const localSubscription = useQuery({
    queryKey: ["push-subscription"],
    queryFn: currentPushSubscription,
    staleTime: 30_000,
  });
  const state = stateQuery.data;
  const availability = getPushAvailability();
  const repairedKey = useRef<string | null>(null);

  // A server key rotation invalidates this device's endpoint. Repair it once per
  // key, silently, the first time the header menu checks in.
  useEffect(() => {
    if (!state?.supported || !state.settings.enabled || !state.vapidPublicKey) return;
    if (repairedKey.current === state.vapidPublicKey) return;
    repairedKey.current = state.vapidPublicKey;
    void repairRotatedSubscription(state.vapidPublicKey)
      .then((didRepair) => {
        if (!didRepair) return;
        void queryClient.invalidateQueries({ queryKey: ["notifications"] });
        void queryClient.invalidateQueries({ queryKey: ["push-subscription"] });
        toast.success("This device was re-registered after the server's push key changed.", { id: "review-card-setting" });
      })
      .catch(() => undefined);
  }, [state?.supported, state?.settings.enabled, state?.vapidPublicKey, queryClient]);

  const saveSettings = useMutation({
    mutationFn: (input: NotificationSettingsInput) => updateNotificationSettings(input),
    onSuccess: (next, input) => {
      queryClient.setQueryData(["notifications"], next);
      if (input.enabled === true) toast.success("Review cards are on for this device.", { id: "review-card-setting" });
      if (input.enabled === false) toast.success("Review cards are off on every device.", { id: "review-card-setting" });
      if (input.quietHours !== undefined) toast.success(input.quietHours ? "Quiet hours saved." : "Quiet hours removed.", { id: "review-card-setting" });
      if (input.intervalMinutes !== undefined) toast.success(`Card interval set to ${input.intervalMinutes} minutes.`, { id: "review-card-setting" });
      if (input.showImage !== undefined) toast.success(input.showImage ? "Cards will show the capture image." : "Cards will stay text-only.", { id: "review-card-setting" });
      if (input.vagueNotifications !== undefined) toast.success(input.vagueNotifications ? "Cards will hide the term until you open them." : "Cards will show the term.", { id: "review-card-setting" });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "The setting could not be saved.", { id: "review-card-setting" }),
  });

  const enableDevice = useMutation({
    mutationFn: async () => {
      if (!state?.vapidPublicKey) throw new Error("This server has not been configured for review cards.");
      if (availability === "insecure") throw new Error("Review cards need HTTPS (or localhost) so the browser can reach the push service.");
      if (availability === "unsupported") throw new Error("This browser cannot receive review cards. On iPhone, add Wordkeep to the Home Screen first.");
      const wasEnabled = state.settings.enabled;
      await subscribeCurrentDevice(state.vapidPublicKey);
      const next = wasEnabled
        ? await getNotificationState()
        : await updateNotificationSettings({ enabled: true });
      return { next, wasEnabled };
    },
    onSuccess: ({ next, wasEnabled }) => {
      queryClient.setQueryData(["notifications"], next);
      void queryClient.invalidateQueries({ queryKey: ["push-subscription"] });
      toast.success(wasEnabled ? "Review cards are on for this device." : "Review cards are on.");
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Review cards could not be enabled."),
  });

  const disableDevice = useMutation({
    mutationFn: async () => {
      await unsubscribeCurrentDevice();
      return getNotificationState();
    },
    onSuccess: (next) => {
      queryClient.setQueryData(["notifications"], next);
      void queryClient.invalidateQueries({ queryKey: ["push-subscription"] });
      toast.success("Review cards are off on this device.");
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "This device could not be turned off."),
  });

  const test = useMutation({
    mutationFn: sendTestNotification,
    onSuccess: () => toast.success("Test card sent."),
    onError: (error) => toast.error(error instanceof Error ? error.message : "The test card could not be sent."),
  });

  const pause = useMutation({
    mutationFn: (until: string | null) => pauseNotifications(until),
    onSuccess: (next, until) => {
      queryClient.setQueryData(["notifications"], next);
      toast.success(until ? "Review cards paused for 8 hours on every device." : "Review cards resumed on every device.");
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Pause could not be changed."),
  });

  const localEndpoint = localSubscription.data?.endpoint ?? null;
  const localRegistered = localEndpoint !== null
    && (state?.subscriptions.some((subscription) => subscription.endpoint === localEndpoint) ?? false);
  const localPending = localSubscription.isPending;
  const pausedUntil = state?.settings.pausedUntil ? new Date(state.settings.pausedUntil).getTime() : 0;
  const paused = pausedUntil > Date.now();
  const busy = saveSettings.isPending || enableDevice.isPending || disableDevice.isPending;
  const deviceError = enableDevice.error ?? disableDevice.error;
  const status = state ? deviceStatusCopy(state, localRegistered, !localPending) : null;

  const setDeviceEnabled = (next: boolean) => {
    if (next) enableDevice.mutate();
    else disableDevice.mutate();
  };

  return {
    stateQuery,
    localSubscription,
    state,
    availability,
    saveSettings,
    enableDevice,
    disableDevice,
    test,
    pause,
    localRegistered,
    localPending,
    paused,
    busy,
    deviceError,
    status,
    setDeviceEnabled,
  };
}

export type ReviewCardsController = ReturnType<typeof useReviewCards>;
