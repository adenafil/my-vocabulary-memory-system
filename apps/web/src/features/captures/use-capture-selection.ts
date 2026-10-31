import { useCallback, useState } from "react";

/**
 * Selection state shared by the Inbox and Session capture grids. The mode owns
 * the list, so a capture deleted from one page cannot leave a stale id behind
 * in another view's selection.
 */
export function useCaptureSelection() {
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);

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

  const cancel = useCallback(() => {
    setSelecting(false);
    setSelected([]);
  }, []);

  return { selecting, selected, begin, start, toggle, cancel };
}
