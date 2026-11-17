import { useCallback, useRef, useState } from "react";
import { stopLoopingSpeechForIds } from "@/features/speech/looping-speech-session";

/**
 * Selection state shared by the Inbox and Session capture grids. The mode owns
 * the list, so a capture deleted from one page cannot leave a stale id behind
 * in another view's selection. Ending the mode also stops a looping reader
 * owned by a selected capture, because its card and control are about to go.
 */
export function useCaptureSelection() {
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  // Page effects depend on `cancel`, so the callbacks stay stable while this
  // ref gives them the latest selection to check against the looping reader.
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

  const begin = useCallback(() => {
    setSelecting(true);
    setSelected([]);
  }, []);

  const start = useCallback((id: string) => {
    setSelecting(true);
    setSelected(current => (current.includes(id) ? current : [...current, id]));
  }, []);

  const toggle = useCallback((id: string) => {
    setSelected(current => (current.includes(id) ? current.filter(value => value !== id) : [...current, id]));
  }, []);

  /** Selects every capture loaded in the current view, without duplicates. */
  const selectAll = useCallback((ids: string[]) => {
    setSelecting(true);
    setSelected([...new Set(ids)]);
  }, []);

  /** Empties the selection but stays in selection mode. */
  const clear = useCallback(() => {
    stopLoopingSpeechForIds(selectedRef.current);
    setSelected([]);
  }, []);

  const cancel = useCallback(() => {
    stopLoopingSpeechForIds(selectedRef.current);
    setSelecting(false);
    setSelected([]);
  }, []);

  return { selecting, selected, begin, start, toggle, selectAll, clear, cancel };
}
