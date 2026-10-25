import { Bell, PaperPlaneTilt, SlidersHorizontal } from "@phosphor-icons/react";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { PushAvailability } from "./push-client";
import { ReviewCardsSetupDialog } from "./review-cards-setup-dialog";
import { SwitchRow } from "./review-cards-switch";
import { useReviewCards } from "./use-review-cards";

function availabilityHelp(availability: PushAvailability): string | null {
  if (availability === "insecure") return "Review cards need HTTPS (or localhost) so the browser can reach the push service.";
  if (availability === "unsupported") return "This browser cannot receive review cards. On iPhone, add Wordkeep to the Home Screen first.";
  return null;
}

export function ReviewCardsMenu() {
  const cards = useReviewCards();
  const [menuOpen, setMenuOpen] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);

  if (cards.stateQuery.isPending) return null;
  const { state, status, availability } = cards;
  if (!state || !state.supported || !status) return null;

  const unavailable = availabilityHelp(availability);
  const enabledDevices = state.subscriptions.filter((subscription) => subscription.enabled).length;
  const switchHelp = cards.localPending
    ? "Checking this browser…"
    : cards.localRegistered
      ? "Cards can arrive on this browser."
      : "Turn on to get cards on this browser.";

  return <>
    <Popover open={menuOpen} onOpenChange={setMenuOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Review cards: ${status.label}`}
          title={`Review cards — ${status.label}`}
          className="app-action"
        >
          <Bell weight="bold" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" collisionPadding={16} className="w-[min(340px,calc(100vw-2rem))]">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-black">Review cards</p>
            <p className="mt-1 text-xs leading-snug text-muted-foreground">{status.detail}</p>
          </div>
          <Badge variant={state.settings.enabled ? "default" : "outline"}>{status.label}</Badge>
        </div>

        <div className="mt-3 rounded-xl border-2 border-ink p-3">
          <SwitchRow
            label="This device"
            help={switchHelp}
            checked={cards.localRegistered}
            disabled={cards.busy || cards.localPending || availability !== "supported"}
            onChange={cards.setDeviceEnabled}
          />
        </div>

        {unavailable && <Alert className="mt-3">{unavailable}</Alert>}
        {cards.deviceError && <Alert className="mt-3">{cards.deviceError.message}</Alert>}

        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={cards.test.isPending || enabledDevices === 0}
            onClick={() => cards.test.mutate()}
          >
            <PaperPlaneTilt weight="bold" /> {cards.test.isPending ? "Sending…" : "Send test card"}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setMenuOpen(false);
              setSetupOpen(true);
            }}
          >
            <SlidersHorizontal weight="bold" /> Setup
          </Button>
        </div>

        <p className="mt-3 text-[11px] leading-snug text-muted-foreground">
          {enabledDevices} device{enabledDevices === 1 ? "" : "s"} receiving cards. Timing and privacy live in Setup.
        </p>
      </PopoverContent>
    </Popover>

    <ReviewCardsSetupDialog open={setupOpen} onOpenChange={setSetupOpen} cards={cards} />
  </>;
}
