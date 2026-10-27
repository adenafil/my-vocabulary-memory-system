import { QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Toaster } from "@/components/ui/sonner";
import { NotificationBridge } from "@/features/notifications/notification-bridge";
import { InstallPromptProvider } from "@/features/pwa/install-prompt";
import { ThemeProvider, useTheme } from "@/features/theme/theme-provider";
import { queryClient } from "@/lib/query-client";

function ThemedToaster() {
  const { mode } = useTheme();
  return <Toaster richColors theme={mode} />;
}

export function Providers({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}><ThemeProvider><InstallPromptProvider><NotificationBridge />{children}<ThemedToaster /></InstallPromptProvider></ThemeProvider></QueryClientProvider>;
}
