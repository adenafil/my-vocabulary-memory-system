import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { pwaIconPath } from "@/features/theme/pwa-assets";
import { useTheme } from "@/features/theme/theme-provider";
import { markInstallBannerSeen, useInstallPrompt } from "./install-prompt";

/**
 * One-time install nudge. The small header button remains after this is
 * dismissed, so "Not now" never removes the way back to installing.
 */
export function InstallBanner() {
  const { bannerOpen, install, dismissBanner } = useInstallPrompt();
  const { skin, mode } = useTheme();

  useEffect(() => {
    if (bannerOpen) markInstallBannerSeen();
  }, [bannerOpen]);

  if (!bannerOpen) return null;

  return (
    <aside
      aria-labelledby="install-banner-title"
      aria-describedby="install-banner-body"
      className="relative z-10 border-b-2 border-ink bg-card px-4 py-3 sm:px-6 md:px-8"
    >
      <div className="mx-auto flex max-w-[1500px] flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <img src={pwaIconPath(skin, mode, 192)} alt="" width={48} height={48} className="size-12 shrink-0 rounded-xl border border-border" />
          <div className="min-w-0">
            <p id="install-banner-title" className="font-heading text-sm font-black">Install Wordkeep</p>
            <p id="install-banner-body" className="mt-0.5 text-xs leading-snug text-muted-foreground">Keep your archive one tap away. Opens like an app.</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={dismissBanner}>Not now</Button>
          <Button size="sm" onClick={() => void install()}>Install</Button>
        </div>
      </div>
    </aside>
  );
}
