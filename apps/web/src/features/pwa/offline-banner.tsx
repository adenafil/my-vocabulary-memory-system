import { useOnlineStatus } from "./use-online-status";

/** Honest offline banner: the shell opens, but collections need internet. */
export function OfflineBanner() {
  const online = useOnlineStatus();
  if (online) return null;
  return (
    <div role="status" className="border-b-2 border-ink bg-amber-200 px-4 py-2 text-center font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-ink">
      You are offline. Shared files and text stay on this device — inbox and curation need internet.
    </div>
  );
}
