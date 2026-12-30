import { useEffect, useRef, type ComponentProps, type MouseEvent as ReactMouseEvent } from "react";
import { Link, useNavigate } from "react-router";

/** A second tap inside this window runs the alternate action instead of navigating. */
export const DOUBLE_TAP_WINDOW_MS = 260;

type DoubleTapLinkProps = Omit<ComponentProps<typeof Link>, "to" | "onClick"> & {
  to: string;
  onOpen?: (() => void) | undefined;
  onDoubleTap: () => void;
};

/**
 * A link that waits out the double-tap window on its first click so a second
 * click can run an alternate action instead of landing on the destination.
 * Keyboard activation and modified clicks keep their native behavior.
 */
export function DoubleTapLink({ to, onOpen, onDoubleTap, ...props }: DoubleTapLinkProps) {
  const navigate = useNavigate();
  const timer = useRef<number | null>(null);

  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  const handleClick = (event: ReactMouseEvent<HTMLAnchorElement>) => {
    const modified = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
    // Keyboard activation and modified clicks keep their native navigation and
    // skip the double-tap window, but still record the visit like before.
    if (modified || event.detail === 0) {
      onOpen?.();
      return;
    }

    event.preventDefault();
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
      onDoubleTap();
      return;
    }

    timer.current = window.setTimeout(() => {
      timer.current = null;
      onOpen?.();
      navigate(to);
    }, DOUBLE_TAP_WINDOW_MS);
  };

  return <Link {...props} to={to} onClick={handleClick} />;
}
