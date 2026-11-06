import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { visualizer } from "rollup-plugin-visualizer";
import { defineConfig } from "vitest/config";

// `bun run analyze` writes stats.html instead of shipping it: the report is a
// debugging aid, never part of a deploy.
const analyze = process.env.ANALYZE === "1";

export default defineConfig({
  plugins: [react(), tailwindcss(), ...(analyze ? [visualizer({ filename: "stats.html", gzipSize: true, brotliSize: true })] : [])],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } },
  server: {
    port: 4321,
    proxy: {
      "/api": "http://127.0.0.1:3000",
      "/health": "http://127.0.0.1:3000",
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    restoreMocks: true,
  },
  build: {
    rollupOptions: {
      onwarn(warning, warn) {
        // Zod ships explanatory comments directly above its `@__PURE__`
        // annotations. Rollup cannot attach them and strips the comments with
        // an INVALID_ANNOTATION warning that no code change can fix.
        const fromZod = `${warning.id ?? ""} ${warning.message}`.includes("/zod/");
        if (warning.code === "INVALID_ANNOTATION" && fromZod) return;
        warn(warning);
      },
      output: {
        // Keep the vendors that every route loads in their own hashed chunks.
        // Only eager modules are listed here: grouping a lazy-only package
        // (radix select, cmdk, zod...) with an eager one would pull it into the
        // initial payload, because a manual chunk is preloaded as a whole.
        manualChunks(id) {
          const moduleId = id.replace(/\\/g, "/");
          if (!moduleId.includes("/node_modules/")) return;
          if (/\/node_modules\/(?:react|react-dom|scheduler)\//.test(moduleId)) return "react";
          if (/\/node_modules\/react-router\//.test(moduleId)) return "router";
          if (/\/node_modules\/@tanstack\/(?:react-query|query-core)\//.test(moduleId)) return "query";
          if (/\/node_modules\/(?:tailwind-merge|clsx|class-variance-authority|sonner)\//.test(moduleId)) return "ui-vendor";
          return;
        },
      },
    },
  },
});
