import { Bell } from "@phosphor-icons/react";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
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
    <DialogContent className="flex max-h-[90dvh] w-[min(620px,calc(100%-2rem))] flex-col overflow-hidden p-0 max-sm:inset-x-2 max-sm:top-[max(0.5rem,env(safe-area-inset-top))] max-sm:bottom-[max(0.5rem,env(safe-area-inset-bottom))] max-sm:max-h-none max-sm:w-auto max-sm:translate-x-0 max-sm:translate-y-0">
      <div className="shrink-0 border-b-2 border-ink bg-card px-5 pb-4 pt-5 sm:px-6 sm:pt-6">
        <DialogHeader className="mb-0">
          <div className="flex flex-wrap items-center gap-2">
            <Sticker tone="purple"><Bell weight="bold" className="mr-1 inline" /> Review cards</Sticker>
            <Badge variant={state.settings.enabled ? "default" : "outline"}>{status.label}</Badge>
          </div>
          <DialogTitle>Review card setup</DialogTitle>
          <DialogDescription>
            One term every {state.settings.intervalMinutes} minutes during your awake hours. A rated term rests for {state.settings.reviewIntervalDays} {state.settings.reviewIntervalDays === 1 ? "day" : "days"}.
          </DialogDescription>
        </DialogHeader>
      </div>

      <div data-testid="review-cards-setup-scroll" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 max-sm:[scrollbar-width:none] max-sm:[&::-webkit-scrollbar]:hidden sm:px-6">
        <ReviewCardsSettings cards={props.cards} />
      </div>
    </DialogContent>
  </Dialog>;
}
