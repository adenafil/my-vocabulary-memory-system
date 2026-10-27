import { DownloadSimple } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { useInstallPrompt } from "./install-prompt";

/** Surfaces the PWA install prompt only when the browser offers it. */
export function InstallButton() {
  const { prompt, install } = useInstallPrompt();
  if (!prompt) return null;
  return <Button variant="ghost" size="icon" className="app-action" onClick={() => void install()} aria-label="Install Wordkeep" title="Install Wordkeep"><DownloadSimple weight="bold" /></Button>;
}
