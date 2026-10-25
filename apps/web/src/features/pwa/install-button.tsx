import { DownloadSimple } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

type PromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

/** Surfaces the PWA install prompt only when the browser offers it. */
export function InstallButton() {
  const [prompt, setPrompt] = useState<PromptEvent | null>(null);

  useEffect(() => {
    const onPrompt = (event: Event) => { event.preventDefault(); setPrompt(event as PromptEvent); };
    const onInstalled = () => setPrompt(null);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => { window.removeEventListener("beforeinstallprompt", onPrompt); window.removeEventListener("appinstalled", onInstalled); };
  }, []);

  if (!prompt) return null;
  return <Button variant="secondary" size="icon" className="app-action" onClick={() => void prompt.prompt()} aria-label="Install Wordkeep" title="Install Wordkeep"><DownloadSimple weight="bold" /></Button>;
}
