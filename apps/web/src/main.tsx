import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router";
import { Providers } from "@/app/providers";
import { router } from "@/app/router";
import { watchForServiceWorkerUpdates } from "@/features/pwa/service-worker";
import "@fontsource-variable/space-grotesk/wght.css";
import "@fontsource-variable/nunito/wght.css";
import "@fontsource-variable/newsreader/wght.css";
import "@fontsource-variable/lora/wght.css";
import "@fontsource/bebas-neue/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-600.css";
import "@fontsource/ibm-plex-mono/latin-700.css";
import "@/styles/globals.css";

createRoot(document.getElementById("root")!).render(<StrictMode><Providers><RouterProvider router={router} /></Providers></StrictMode>);

// Registered in development too: review cards need an active worker before the
// owner can opt in from the review page.
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").then(registration => {
      if (!import.meta.env.PROD) return;
      watchForServiceWorkerUpdates(registration);
    }).catch(() => undefined);
  });
}
