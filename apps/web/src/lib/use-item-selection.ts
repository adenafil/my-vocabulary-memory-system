import { useCallback, useRef, useState } from "react";

/**
 * Selection state shared by selectable grids and lists. The mode owns the list
 * so a deleted row cannot leave a stale id behind in another view's selection.
 */
export function useItemSelection({ onClear }: { onClear?: (selected: readonly string[]) => void } = {}) {
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  // Page effects depend on `clear` and `cancel`, so the callbacks stay stable
  // while this ref gives them the latest selection.
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const onClearRef = useRef(onClear);
  onClearRef.current = onClear;
  const notifyClear = useCallback(() => {
    onClearRef.current?.(selectedRef.current);
  }, []);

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

  /** Selects every loaded id in the current view, without duplicates. */
  const selectAll = useCallback((ids: string[]) => {
    setSelecting(true);
    setSelected([...new Set(ids)]);
  }, []);

  /** Empties the selection but stays in selection mode. */
  const clear = useCallback(() => {
    notifyClear();
    setSelected([]);
  }, [notifyClear]);

  const cancel = useCallback(() => {
    notifyClear();
    setSelecting(false);
    setSelected([]);
  }, [notifyClear]);

  return { selecting, selected, begin, start, toggle, selectAll, clear, cancel };
}
