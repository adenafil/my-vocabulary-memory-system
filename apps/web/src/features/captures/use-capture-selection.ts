import { stopLoopingSpeechForIds } from "@/features/speech/looping-speech-session";
import { useItemSelection } from "@/lib/use-item-selection";

/**
 * Capture selection adds one concern to the shared selection state: ending
 * the mode also stops a looping reader owned by a selected capture, because
 * its card and control are about to go.
 */
export function useCaptureSelection() {
  return useItemSelection({ onClear: stopLoopingSpeechForIds });
}
