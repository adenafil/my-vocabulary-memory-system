import { useOnlineStatus } from "./use-online-status";

/** Honest offline banner: the shell opens, but collections need internet. */
export function OfflineBanner() {
  const online = useOnlineStatus();
  if (online) return null;
  return (
    <div role="status" className="relative z-10 border-b-2 border-ink bg-sticker-yellow px-4 py-2 text-center font-mono text-[0.6875rem] font-bold uppercase tracking-[0.14em] text-sticker-ink">
      You are offline. Shared files and text stay on this device — inbox and curation need internet.
    </div>
  );
}
