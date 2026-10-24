import { Bell, BellSlash, CheckCircle, DeviceMobile, PaperPlaneTilt } from "@phosphor-icons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sticker } from "@/components/ui/sticker";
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
} from "./push-client";
import type { NotificationRunState, NotificationSettingsInput, NotificationState } from "@/types/api";

const intervalOptions = [5, 10, 15, 30, 60] as const;

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function minutesToTime(minutes: number): string {
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

function timeToMinutes(value: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

function wibTime(iso: string | null): string | null {
  if (!iso) return null;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

function statusCopy(state: NotificationState): { label: string; detail: string; tone: "lime" | "yellow" | "pink" | "paper" | "cyan" } {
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
    case "resting":
      return {
        label: "Resting",
        detail: "Every waiting term is inside its 72-hour cooldown after a review.",
        tone: "paper",
      };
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

function SwitchRow(props: {
  label: string;
  help: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return <div className="flex items-start justify-between gap-4 py-3">
    <div className="min-w-0">
      <p className="text-sm font-bold">{props.label}</p>
      <p className="mt-0.5 text-xs leading-snug text-muted-foreground">{props.help}</p>
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={props.checked}
      aria-label={props.label}
      disabled={props.disabled}
      onClick={() => props.onChange(!props.checked)}
      className={`relative mt-1 h-7 w-12 shrink-0 rounded-full border-2 border-ink transition-colors disabled:opacity-50 ${props.checked ? "bg-sticker-lime" : "bg-muted"}`}
    >
      <span className={`absolute top-0.5 size-5 rounded-full border-2 border-ink bg-card transition-transform ${props.checked ? "translate-x-[22px]" : "translate-x-0.5"}`} aria-hidden />
    </button>
  </div>;
}

export function ReviewCardsPanel() {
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

  const [quietEnabled, setQuietEnabled] = useState(true);
  const [quietStart, setQuietStart] = useState("23:00");
  const [quietEnd, setQuietEnd] = useState("06:00");
  const [formError, setFormError] = useState<string | null>(null);
  const repairedKey = useRef<string | null>(null);

  useEffect(() => {
    if (!state) return;
    const quiet = state.settings.quietHours;
    setQuietEnabled(quiet !== null);
    setQuietStart(minutesToTime(quiet?.start ?? 1_380));
    setQuietEnd(minutesToTime(quiet?.end ?? 360));
  }, [state?.settings.quietHours?.start, state?.settings.quietHours?.end]);

  // A server key rotation invalidates this device's endpoint. Repair it once per
  // key, silently, while the owner is already looking at the panel.
  useEffect(() => {
    if (!state?.supported || !state.settings.enabled || !state.vapidPublicKey) return;
    if (repairedKey.current === state.vapidPublicKey) return;
    repairedKey.current = state.vapidPublicKey;
    void repairRotatedSubscription(state.vapidPublicKey)
      .then((didRepair) => {
        if (!didRepair) return;
        void queryClient.invalidateQueries({ queryKey: ["notifications"] });
        void queryClient.invalidateQueries({ queryKey: ["push-subscription"] });
        toast.success("This device was re-registered after the server's push key changed.");
      })
      .catch(() => undefined);
  }, [state?.supported, state?.settings.enabled, state?.vapidPublicKey, queryClient]);

  const saveSettings = useMutation({
    mutationFn: (input: NotificationSettingsInput) => updateNotificationSettings(input),
    onSuccess: (next, input) => {
      queryClient.setQueryData(["notifications"], next);
      if (input.enabled === true) toast.success("Review cards are on for this device.");
      if (input.enabled === false) toast.success("Review cards are off.");
      if (input.quietHours !== undefined) toast.success(input.quietHours ? "Quiet hours saved." : "Quiet hours removed.");
      if (input.intervalMinutes !== undefined) toast.success(`Card interval set to ${input.intervalMinutes} minutes.`);
      if (input.showImage !== undefined) toast.success(input.showImage ? "Cards will show the capture image." : "Cards will stay text-only.");
      if (input.vagueNotifications !== undefined) toast.success(input.vagueNotifications ? "Cards will hide the term until you open them." : "Cards will show the term.");
      setFormError(null);
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "The setting could not be saved."),
  });

  const enable = useMutation({
    mutationFn: async () => {
      if (!state?.vapidPublicKey) throw new Error("This server has not been configured for review cards.");
      if (availability === "insecure") throw new Error("Review cards need HTTPS (or localhost) so the browser can reach the push service.");
      if (availability === "unsupported") throw new Error("This browser cannot receive review cards. On iPhone, add Wordkeep to the Home Screen first.");
      await subscribeCurrentDevice(state.vapidPublicKey);
      return updateNotificationSettings({ enabled: true });
    },
    onSuccess: (next) => {
      queryClient.setQueryData(["notifications"], next);
      void queryClient.invalidateQueries({ queryKey: ["push-subscription"] });
      setFormError(null);
      toast.success("Review cards are on.");
    },
    onError: (error) => setFormError(error instanceof Error ? error.message : "Review cards could not be enabled."),
  });

  const registerDevice = useMutation({
    mutationFn: async () => {
      if (!state?.vapidPublicKey) throw new Error("This server has not been configured for review cards.");
      await subscribeCurrentDevice(state.vapidPublicKey);
      return getNotificationState();
    },
    onSuccess: (next) => {
      queryClient.setQueryData(["notifications"], next);
      void queryClient.invalidateQueries({ queryKey: ["push-subscription"] });
      setFormError(null);
      toast.success("This device is registered for review cards.");
    },
    onError: (error) => setFormError(error instanceof Error ? error.message : "This device could not be registered."),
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
      toast.success(until ? "Review cards paused for 8 hours." : "Review cards resumed.");
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Pause could not be changed."),
  });

  if (stateQuery.isPending) return null;
  if (!state || !state.supported) return null;

  const status = statusCopy(state);
  const busy = saveSettings.isPending || enable.isPending || registerDevice.isPending;
  const localEndpoint = localSubscription.data?.endpoint ?? null;
  const localRegistered = localEndpoint !== null
    && state.subscriptions.some((subscription) => subscription.endpoint === localEndpoint);
  const pausedUntil = state.settings.pausedUntil ? new Date(state.settings.pausedUntil).getTime() : 0;
  const paused = pausedUntil > Date.now();
  const quietSave = () => {
    const start = timeToMinutes(quietStart);
    const end = timeToMinutes(quietEnd);
    if (quietEnabled && (start === null || end === null)) {
      setFormError("Enter both quiet-hour times as HH:MM.");
      return;
    }
    if (quietEnabled && start === end) {
      setFormError("Quiet hours need different start and end times.");
      return;
    }
    saveSettings.mutate({ quietHours: quietEnabled ? { start: start!, end: end! } : null });
  };

  return <section className="mt-6 rounded-2xl border-2 border-ink bg-card p-5 shadow-hard" aria-labelledby="review-cards-heading">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <Sticker tone="purple"><Bell weight="bold" className="mr-1 inline" /> Review cards</Sticker>
          <Badge variant={state.settings.enabled ? "default" : "outline"}>{status.label}</Badge>
        </div>
        <h2 id="review-cards-heading" className="mt-3 text-2xl font-black tracking-[-0.02em]">A tap on the shoulder, not a streak.</h2>
        <p className="mt-1 max-w-[62ch] text-sm leading-relaxed text-muted-foreground">
          One term every {state.settings.intervalMinutes} minutes during your awake hours. Reveal the meaning from your lock screen, then mark it known or still learning, or open the quick sheet for all four ratings. A rated term rests for 72 hours.
        </p>
      </div>
      {state.settings.enabled
        ? <Button variant="secondary" disabled={busy} onClick={() => saveSettings.mutate({ enabled: false })}><BellSlash weight="bold" /> Turn off</Button>
        : <Button variant="lime" disabled={busy} onClick={() => enable.mutate()}>{enable.isPending ? "Turning on…" : <><Bell weight="bold" /> Enable on this device</>}</Button>}
    </div>

    {(formError || enable.isError || registerDevice.isError) && <Alert className="mt-4">{formError ?? "Review cards could not be enabled."}</Alert>}

    {state.settings.enabled && <>
      <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border-2 border-ink bg-muted/50 p-3">
        <CheckCircle weight="fill" className="shrink-0" />
        <p className="min-w-0 flex-1 text-sm font-semibold">{status.detail}</p>
        {availability === "unsupported" && <Badge variant="destructive">Browser unsupported</Badge>}
        {availability === "insecure" && <Badge variant="destructive">Needs HTTPS</Badge>}
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" disabled={test.isPending || !state.subscriptions.length} onClick={() => test.mutate()}><PaperPlaneTilt weight="bold" /> {test.isPending ? "Sending…" : "Send test card"}</Button>
        <Button variant="secondary" size="sm" disabled={busy || registerDevice.isPending || localRegistered} onClick={() => registerDevice.mutate()}><DeviceMobile weight="bold" /> {localRegistered ? "This device is registered" : "Register this device"}</Button>
        {paused
          ? <Button variant="secondary" size="sm" disabled={pause.isPending} onClick={() => pause.mutate(null)}>Resume now</Button>
          : <Button variant="ghost" size="sm" disabled={pause.isPending} onClick={() => pause.mutate(new Date(Date.now() + 8 * 60 * 60 * 1_000).toISOString())}>Pause 8 hours</Button>}
        <span className="self-center font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{state.subscriptions.length} device{state.subscriptions.length === 1 ? "" : "s"} · {state.status.servedToday} card{state.status.servedToday === 1 ? "" : "s"} today</span>
      </div>

      <details className="mt-4 border-t-2 border-border pt-4">
        <summary className="cursor-pointer select-none font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Timing and privacy</summary>
        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <Label htmlFor="notification-interval">Minutes between cards</Label>
              <Select
                value={String(state.settings.intervalMinutes)}
                onValueChange={(value) => saveSettings.mutate({ intervalMinutes: Number(value) })}
                disabled={busy}
              >
                <SelectTrigger id="notification-interval" className="mt-1 w-36"><SelectValue /></SelectTrigger>
                <SelectContent>{intervalOptions.map((value) => <SelectItem key={value} value={String(value)}>Every {value} min</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <p className="max-w-sm pb-2 text-xs leading-snug text-muted-foreground">Cards respect the 72-hour review cooldown. When the queue is empty, they stop quietly until something new is ready.</p>
          </div>

          <div className="rounded-xl border-2 border-border p-3">
            <SwitchRow
              label="Quiet hours"
              help="During quiet hours the scheduler silently skips this owner."
              checked={quietEnabled}
              disabled={busy}
              onChange={(next) => setQuietEnabled(next)}
            />
            {quietEnabled && <div className="mt-1 flex flex-wrap items-end gap-3">
              <div>
                <Label htmlFor="quiet-start">From</Label>
                <Input id="quiet-start" type="time" value={quietStart} onChange={(event) => setQuietStart(event.target.value)} disabled={busy} className="mt-1 w-32" />
              </div>
              <div>
                <Label htmlFor="quiet-end">Until</Label>
                <Input id="quiet-end" type="time" value={quietEnd} onChange={(event) => setQuietEnd(event.target.value)} disabled={busy} className="mt-1 w-32" />
              </div>
              <span className="pb-2 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">WIB</span>
            </div>}
            <Button variant="secondary" size="sm" className="mt-3" disabled={busy} onClick={quietSave}>{saveSettings.isPending ? "Saving…" : "Save quiet hours"}</Button>
          </div>

          <div className="rounded-xl border-2 border-border p-3">
            <SwitchRow
              label="Show the capture image"
              help="Android shows a large image under the card. Turn this off for a text-only notification."
              checked={state.settings.showImage}
              disabled={busy}
              onChange={(next) => saveSettings.mutate({ showImage: next })}
            />
            <div className="border-t-2 border-border" />
            <SwitchRow
              label="Vague cards"
              help="Hide the term and image on the lock screen; tap the card to see it in the app. Useful in public."
              checked={state.settings.vagueNotifications}
              disabled={busy}
              onChange={(next) => saveSettings.mutate({ vagueNotifications: next })}
            />
          </div>

          <p className="text-xs leading-snug text-muted-foreground">Android Chrome allows two action buttons: <strong>Reveal</strong>, then <strong>Known</strong> or <strong>Still learning</strong>. The quick sheet carries all four ratings. iPhone receives the card without action buttons.</p>
        </div>
      </details>
    </>}
  </section>;
}
