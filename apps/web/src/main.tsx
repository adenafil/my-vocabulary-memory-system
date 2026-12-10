import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router";
import { Providers } from "@/app/providers";
import { router } from "@/app/router";
import { watchForServiceWorkerUpdates } from "@/features/pwa/service-worker";
import { watchForStaleChunks } from "@/features/pwa/stale-chunk-reload";
import { ensureSkinFonts } from "@/features/theme/skin-fonts";
import { isSkinId } from "@/features/theme/skins";
// Album is the default skin, so its four families stay in the first payload.
// Skins that need Space Grotesk, IBM Plex Mono, Newsreader, Lora, Source Sans 3,
// or Source Serif 4 fetch those chunks on selection (see
// features/theme/skin-fonts.ts). JetBrains Mono stays eager for Album and
// covers Claude's code.
import "@fontsource-variable/plus-jakarta-sans/wght.css";
import "@fontsource-variable/dm-sans/wght.css";
import "@fontsource-variable/jetbrains-mono/wght.css";
import "@fontsource/bebas-neue/latin-400.css";
import "@/styles/globals.css";

// index.html has already resolved the saved skin before this module runs, so
// a non-Album visitor starts the right font request on the first tick.
const savedSkin = document.documentElement.dataset.skin ?? null;
if (isSkinId(savedSkin)) ensureSkinFonts(savedSkin);

createRoot(document.getElementById("root")!).render(<StrictMode><Providers><RouterProvider router={router} /></Providers></StrictMode>);

// Registered before any lazy route import can fail: an old tab asking for a
// chunk removed by a deploy reloads once instead of showing a MIME error.
watchForStaleChunks();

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
