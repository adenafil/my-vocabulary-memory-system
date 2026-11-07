import { Bell } from "@phosphor-icons/react";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Sticker } from "@/components/ui/sticker";
import { ReviewCardsSettings } from "./review-cards-settings";
import type { ReviewCardsController } from "./use-review-cards";

export function ReviewCardsSetupDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cards: ReviewCardsController;
}) {
  const { state, status } = props.cards;
  if (!state || !status) return null;

  return <Dialog open={props.open} onOpenChange={props.onOpenChange}>
    <DialogContent className="w-[min(620px,calc(100%-2rem))] max-sm:inset-x-2 max-sm:top-[max(0.5rem,env(safe-area-inset-top))] max-sm:bottom-[max(0.5rem,env(safe-area-inset-bottom))] max-sm:max-h-none max-sm:w-auto max-sm:translate-x-0 max-sm:translate-y-0">
      <DialogHeader>
        <div className="flex flex-wrap items-center gap-2">
          <Sticker tone="purple"><Bell weight="bold" className="mr-1 inline" /> Review cards</Sticker>
          <Badge variant={state.settings.enabled ? "default" : "outline"}>{status.label}</Badge>
        </div>
        <DialogTitle>Review card setup</DialogTitle>
        <DialogDescription>
          One term every {state.settings.intervalMinutes} minutes during your awake hours. A rated term rests for {state.settings.reviewIntervalDays} {state.settings.reviewIntervalDays === 1 ? "day" : "days"}.
        </DialogDescription>
      </DialogHeader>

      <DialogBody data-testid="review-cards-setup-scroll">
        <ReviewCardsSettings cards={props.cards} />
      </DialogBody>
    </DialogContent>
  </Dialog>;
}
