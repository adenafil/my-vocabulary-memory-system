import { QueryClientProvider } from "@tanstack/react-query";
import { useEffect, type ReactNode } from "react";
import { Toaster } from "@/components/ui/sonner";
import { NotificationBridge } from "@/features/notifications/notification-bridge";
import { installZoomLock } from "@/features/preferences/zoom-lock";
import { InstallPromptProvider } from "@/features/pwa/install-prompt";
import { LoopingSpeechDriver } from "@/features/speech/looping-speech-driver";
import { ThemeProvider, useTheme } from "@/features/theme/theme-provider";
import { queryClient } from "@/lib/query-client";

function ThemedToaster() {
  const { mode } = useTheme();
  return <Toaster richColors theme={mode} />;
}

function ZoomLockEffect() {
  useEffect(() => installZoomLock(), []);
  return null;
}

export function Providers({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}><ZoomLockEffect /><LoopingSpeechDriver /><ThemeProvider><InstallPromptProvider><NotificationBridge />{children}<ThemedToaster /></InstallPromptProvider></ThemeProvider></QueryClientProvider>;
}
