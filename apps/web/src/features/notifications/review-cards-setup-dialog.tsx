import { Bell, BellSlash } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sticker } from "@/components/ui/sticker";
import { SwitchRow } from "./review-cards-switch";
import { intervalOptions, minutesToTime, timeToMinutes, type ReviewCardsController } from "./use-review-cards";

export function ReviewCardsSetupDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cards: ReviewCardsController;
}) {
  const { state, saveSettings, pause, status, busy, paused, localRegistered, localPending } = props.cards;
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

  if (!state || !status) return null;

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

  return <Dialog open={props.open} onOpenChange={props.onOpenChange}>
    <DialogContent className="flex max-h-[90dvh] w-[min(620px,calc(100%-2rem))] flex-col overflow-hidden p-0 max-sm:inset-x-2 max-sm:top-[max(0.5rem,env(safe-area-inset-top))] max-sm:bottom-[max(0.5rem,env(safe-area-inset-bottom))] max-sm:max-h-none max-sm:w-auto max-sm:translate-x-0 max-sm:translate-y-0">
      <div className="shrink-0 border-b-2 border-ink bg-card px-5 pb-4 pt-5 sm:px-6 sm:pt-6">
        <DialogHeader className="mb-0">
          <div className="flex flex-wrap items-center gap-2">
            <Sticker tone="purple"><Bell weight="bold" className="mr-1 inline" /> Review cards</Sticker>
            <Badge variant={state.settings.enabled ? "default" : "outline"}>{status.label}</Badge>
          </div>
          <DialogTitle>Review card setup</DialogTitle>
          <DialogDescription>
            One term every {state.settings.intervalMinutes} minutes during your awake hours. A rated term rests for 72 hours.
          </DialogDescription>
        </DialogHeader>
      </div>

      <div data-testid="review-cards-setup-scroll" className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-5 max-sm:[scrollbar-width:none] max-sm:[&::-webkit-scrollbar]:hidden sm:px-6">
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

        <div className="rounded-xl border-2 border-border p-3">
          <p className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Devices</p>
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
        </div>

        {formError && <Alert>{formError}</Alert>}

        <p className="text-xs leading-snug text-muted-foreground">Android Chrome allows two action buttons: <strong>Reveal</strong>, then <strong>Known</strong> or <strong>Still learning</strong>. The quick sheet carries all four ratings. iPhone receives the card without action buttons.</p>
      </div>
    </DialogContent>
  </Dialog>;
}
