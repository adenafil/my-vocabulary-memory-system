import { QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Toaster } from "@/components/ui/sonner";
import { NotificationBridge } from "@/features/notifications/notification-bridge";
import { ThemeProvider } from "@/features/theme/theme-provider";
import { queryClient } from "@/lib/query-client";

export function Providers({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}><ThemeProvider><NotificationBridge />{children}<Toaster richColors /></ThemeProvider></QueryClientProvider>;
}
