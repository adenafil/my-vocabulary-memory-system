import { CornersIn } from "@phosphor-icons/react";
import { SwitchRow } from "@/components/ui/switch-row";
import { useZoomLockEnabled } from "./use-zoom-lock";
import { setZoomLockEnabled } from "./zoom-lock";

/**
 * Device-local guard against accidental browser page zoom. Keyboard shortcuts
 * and the browser's own menu still win, so the copy names that limit plainly.
 */
export function ZoomLockSetting() {
  const enabled = useZoomLockEnabled();

  return <section aria-labelledby="page-zoom-title" className="rounded-2xl border-2 border-ink bg-card p-5 shadow-hard">
    <p className="flex items-center gap-1.5 font-mono text-[0.6875rem] font-bold uppercase tracking-[0.16em] text-muted-foreground"><CornersIn weight="bold" aria-hidden className="size-3.5" />Display</p>
    <h2 id="page-zoom-title" className="mt-1 text-xl font-black">Page zoom</h2>
    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Keep the page from changing size when a pinch or scroll was meant to move it.</p>
    <div className="mt-3 rounded-xl border-2 border-ink/20 bg-muted/20 p-3">
      <SwitchRow
        label="Lock page zoom"
        help="Best effort: stops pinch and Ctrl + scroll zoom on this device. Browser menu zoom, keyboard shortcuts, and accessibility zoom cannot be blocked by a web page."
        checked={enabled}
        onChange={setZoomLockEnabled}
      />
    </div>
    <p className="mt-2 text-xs leading-snug text-muted-foreground">Saved on this device. Image zoom inside the app still works.</p>
  </section>;
}
