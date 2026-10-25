import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router";
import { toast } from "sonner";
import { Providers } from "@/app/providers";
import { router } from "@/app/router";
import "@fontsource-variable/space-grotesk/wght.css";
import "@fontsource-variable/nunito/wght.css";
import "@fontsource-variable/newsreader/wght.css";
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
      registration.addEventListener("updatefound", () => {
        const worker = registration.installing;
        worker?.addEventListener("statechange", () => {
          if (worker.state === "installed" && navigator.serviceWorker.controller) {
            toast.info("A new Wordkeep version is ready.", { action: { label: "Reload", onClick: () => window.location.reload() } });
          }
        });
      });
    }).catch(() => undefined);
  });
}
