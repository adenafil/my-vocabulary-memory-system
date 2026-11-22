import { Bell, BellSlash, PaperPlaneTilt } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SwitchRow } from "@/components/ui/switch-row";
import type { PushAvailability } from "./push-client";
import { intervalOptions, minutesToTime, timeToMinutes, type ReviewCardsController } from "./use-review-cards";

export function availabilityHelp(availability: PushAvailability): string | null {
  if (availability === "insecure") return "Review cards need HTTPS (or localhost) so the browser can reach the push service.";
  if (availability === "unsupported") return "This browser cannot receive review cards. On iPhone, add Wordkeep to the Home Screen first.";
  return null;
}

export function ReviewCardsSettings({ cards }: { cards: ReviewCardsController }) {
  const { state, saveSettings, pause, status, busy, paused, localRegistered, localPending, availability, test, deviceError, setDeviceEnabled } = cards;
  const [quietEnabled, setQuietEnabled] = useState(true);
  const [quietStart, setQuietStart] = useState("23:00");
  const [quietEnd, setQuietEnd] = useState("06:00");
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!state) return;
    const quiet = state.settings.quietHours;
    setQuietEnabled(quiet !== null);
    setQuietStart(minutesToTime(quiet?.start ?? 1_380));
    setQuietEnd(minutesToTime(quiet?.end ?? 360));
  }, [state?.settings.quietHours?.start, state?.settings.quietHours?.end]);

  if (!state || !status) {
    return <p className="rounded-xl border-2 border-dashed border-ink bg-muted/40 p-4 text-sm text-muted-foreground">Review card settings are not available in this browser.</p>;
  }

  const intervalDays = state.settings.reviewIntervalDays;
  const restLabel = `${intervalDays} ${intervalDays === 1 ? "day" : "days"}`;
  const unavailable = availabilityHelp(availability);
  const enabledDevices = state.subscriptions.filter((subscription) => subscription.enabled).length;
  const switchHelp = localPending
    ? "Checking this browser…"
    : localRegistered
      ? "Cards can arrive on this browser."
      : "Turn on to get cards on this browser.";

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
    setFormError(null);
    saveSettings.mutate({ quietHours: quietEnabled ? { start: start!, end: end! } : null });
  };

  return <div className="space-y-4">
    <section className="rounded-2xl border-2 border-ink bg-card p-4" aria-labelledby="review-cards-status">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id="review-cards-status" className="flex items-center gap-2 text-lg font-black"><Bell weight="bold" aria-hidden /> Review cards</h3>
          <p className="mt-1 text-sm leading-snug text-muted-foreground">{status.detail}</p>
        </div>
        <Badge variant={state.settings.enabled ? "default" : "outline"}>{status.label}</Badge>
      </div>

      <div className="mt-3 rounded-xl border-2 border-ink/20 bg-muted/20 p-3">
        <SwitchRow
          label="This device"
          help={switchHelp}
          checked={localRegistered}
          disabled={busy || localPending || availability !== "supported"}
          onChange={setDeviceEnabled}
        />
      </div>

      {unavailable && <Alert className="mt-3">{unavailable}</Alert>}
      {deviceError && <Alert className="mt-3">{deviceError.message}</Alert>}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={test.isPending || enabledDevices === 0}
          onClick={() => test.mutate()}
        >
          <PaperPlaneTilt weight="bold" /> {test.isPending ? "Sending…" : "Send test card"}
        </Button>
        <p className="text-xs text-muted-foreground">{enabledDevices} device{enabledDevices === 1 ? "" : "s"} receiving cards.</p>
      </div>
    </section>

    <section className="rounded-2xl border-2 border-ink bg-card p-4" aria-labelledby="review-cards-timing">
      <h3 id="review-cards-timing" className="text-lg font-black">Timing and privacy</h3>
      <div className="mt-3 flex flex-wrap items-end gap-3">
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
        <p className="max-w-sm pb-2 text-xs leading-snug text-muted-foreground">Cards respect the {restLabel} review spacing. When the queue is empty, they stop quietly until something new is ready.</p>
      </div>

      <div className="mt-3 rounded-xl border-2 border-border p-3">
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
          <span className="pb-2 font-mono text-[0.6875rem] uppercase tracking-wider text-muted-foreground">WIB</span>
        </div>}
        <Button variant="secondary" size="sm" className="mt-3" disabled={busy} onClick={quietSave}>{saveSettings.isPending ? "Saving…" : "Save quiet hours"}</Button>
      </div>

      <div className="mt-3 rounded-xl border-2 border-border p-3">
        <SwitchRow
          label="Show the capture image"
          help="Android shows the full-size capture image under the card. Turn this off for a text-only notification."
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

      {formError && <Alert>{formError}</Alert>}
    </section>

    <section className="rounded-2xl border-2 border-ink bg-card p-4" aria-labelledby="review-cards-devices">
      <h3 id="review-cards-devices" className="text-lg font-black">Devices</h3>
      <p className="mt-2 text-sm font-semibold">
        {state.subscriptions.length} device{state.subscriptions.length === 1 ? "" : "s"} registered
        <span className="font-normal text-muted-foreground"> · This device {localPending ? "checking…" : localRegistered ? "registered" : "not registered"}.</span>
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {paused
          ? <Button variant="secondary" size="sm" disabled={pause.isPending} onClick={() => pause.mutate(null)}>Resume all devices</Button>
          : <Button variant="secondary" size="sm" disabled={pause.isPending} onClick={() => pause.mutate(new Date(Date.now() + 8 * 60 * 60 * 1_000).toISOString())}>Pause all devices · 8h</Button>}
        {state.settings.enabled && <Button variant="ghost" size="sm" disabled={busy} onClick={() => saveSettings.mutate({ enabled: false })}><BellSlash weight="bold" /> Turn off everywhere</Button>}
      </div>
      <p className="mt-2 text-xs leading-snug text-muted-foreground">Pause and “turn off everywhere” apply to every registered device, not just this browser.</p>
    </section>

    <p className="text-xs leading-snug text-muted-foreground">Android Chrome allows two action buttons: <strong>Reveal</strong>, then <strong>Known</strong> or <strong>Still learning</strong>. The quick sheet carries all four ratings. iPhone receives the card without action buttons.</p>
  </div>;
}
