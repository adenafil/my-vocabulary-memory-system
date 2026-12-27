import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { visualizer } from "rollup-plugin-visualizer";
import { defineConfig } from "vitest/config";
import type { Plugin } from "vite";

// `bun run analyze` writes stats.html instead of shipping it: the report is a
// debugging aid, never part of a deploy.
const analyze = process.env.ANALYZE === "1";

/**
 * pdf.js needs its wasm decoders (JBIG2/OpenJPEG for scanned pages), CMaps,
 * standard fonts, and ICC profiles at runtime. The worker only fetches them
 * when `getDocument` is given URLs, so this plugin serves the installed
 * `pdfjs-dist` copies from a versioned same-origin path in dev and copies
 * them into the build output for deploys. The path is handed to the import
 * dialog through a virtual module so the version can never drift from the
 * installed package.
 */
const PDFJS_ASSET_DIRECTORIES = ["wasm", "cmaps", "standard_fonts", "iccs"] as const;
const PDFJS_REQUIRED_ASSETS = [
  "wasm/jbig2.wasm",
  "wasm/jbig2_nowasm_fallback.js",
  "wasm/openjpeg.wasm",
  "wasm/openjpeg_nowasm_fallback.js",
  "wasm/qcms_bg.wasm",
] as const;
const PDFJS_VIRTUAL_MODULE_ID = "virtual:wordkeep-pdfjs-assets";
const PDFJS_RESOLVED_VIRTUAL_MODULE_ID = `\0${PDFJS_VIRTUAL_MODULE_ID}`;

const requireFromConfig = createRequire(import.meta.url);
const pdfjsPackageJsonPath = requireFromConfig.resolve("pdfjs-dist/package.json");
const pdfjsRoot = path.dirname(pdfjsPackageJsonPath);
const pdfjsVersion = (JSON.parse(fs.readFileSync(pdfjsPackageJsonPath, "utf8")) as { version?: unknown }).version as string;
if (typeof pdfjsVersion !== "string" || pdfjsVersion.length === 0) {
  throw new Error("Could not determine the installed pdfjs-dist version; PDF import assets cannot be served.");
}
const PDFJS_ASSET_BASE_URL = `/pdfjs-assets/${pdfjsVersion}/`;

function assertPdfjsAssets(): void {
  const problems: string[] = [];
  for (const asset of PDFJS_REQUIRED_ASSETS) {
    if (!fs.existsSync(path.join(pdfjsRoot, asset))) problems.push(asset);
  }
  const expectedExtensions: Record<(typeof PDFJS_ASSET_DIRECTORIES)[number], string> = {
    wasm: ".wasm",
    cmaps: ".bcmap",
    standard_fonts: ".pfb",
    iccs: ".icc",
  };
  for (const directory of PDFJS_ASSET_DIRECTORIES) {
    const entries = fs.existsSync(path.join(pdfjsRoot, directory))
      ? fs.readdirSync(path.join(pdfjsRoot, directory))
      : [];
    if (!entries.some(entry => entry.endsWith(expectedExtensions[directory]))) {
      problems.push(`${directory}/*${expectedExtensions[directory]}`);
    }
  }
  if (problems.length > 0) {
    throw new Error(
      `pdfjs-dist is missing assets required to decode scanned PDFs (${problems.join(", ")}). `
      + "Reinstall dependencies so the full pdfjs-dist package is present.",
    );
  }
}
assertPdfjsAssets();

function pdfjsAssetContentType(filePath: string): string {
  switch (path.extname(filePath).toLowerCase()) {
    case ".wasm": return "application/wasm";
    case ".js": case ".mjs": return "text/javascript; charset=utf-8";
    case ".json": return "application/json; charset=utf-8";
    default: return "application/octet-stream";
  }
}

function wordkeepPdfjsAssets(): Plugin {
  return {
    name: "wordkeep-pdfjs-assets",
    resolveId(id) {
      if (id === PDFJS_VIRTUAL_MODULE_ID) return PDFJS_RESOLVED_VIRTUAL_MODULE_ID;
      return undefined;
    },
    load(id) {
      if (id !== PDFJS_RESOLVED_VIRTUAL_MODULE_ID) return undefined;
      return `export const PDFJS_ASSET_BASE_URL = ${JSON.stringify(PDFJS_ASSET_BASE_URL)};`;
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if ((request.method !== "GET" && request.method !== "HEAD") || !request.url) {
          next();
          return;
        }
        let pathname: string;
        try {
          pathname = decodeURIComponent(new URL(request.url, "http://wordkeep.local").pathname);
        } catch {
          response.statusCode = 400;
          response.end("Bad request");
          return;
        }
        if (!pathname.startsWith(PDFJS_ASSET_BASE_URL)) {
          next();
          return;
        }
        const relativePath = pathname.slice(PDFJS_ASSET_BASE_URL.length);
        const normalizedPath = path.normalize(relativePath);
        const [directory] = normalizedPath.split(path.sep);
        if (
          !relativePath
          || relativePath.endsWith("/")
          || normalizedPath === ".."
          || normalizedPath.startsWith(`..${path.sep}`)
          || path.isAbsolute(normalizedPath)
          || !(PDFJS_ASSET_DIRECTORIES as readonly string[]).includes(directory ?? "")
        ) {
          response.statusCode = 404;
          response.end("Not found");
          return;
        }
        const filePath = path.resolve(pdfjsRoot, normalizedPath);
        const fromRoot = path.relative(pdfjsRoot, filePath);
        if (fromRoot.startsWith(`..${path.sep}`) || path.isAbsolute(fromRoot)) {
          response.statusCode = 404;
          response.end("Not found");
          return;
        }
        fs.stat(filePath, (error, stats) => {
          if (error || !stats.isFile()) {
            response.statusCode = 404;
            response.end("Not found");
            return;
          }
          response.statusCode = 200;
          response.setHeader("Content-Type", pdfjsAssetContentType(filePath));
          response.setHeader("Content-Length", String(stats.size));
          response.setHeader("Cache-Control", "public, max-age=31536000, immutable");
          if (request.method === "HEAD") {
            response.end();
            return;
          }
          const stream = fs.createReadStream(filePath);
          stream.on("error", () => {
            if (!response.headersSent) response.statusCode = 500;
            response.end();
          });
          stream.pipe(response);
        });
      });
    },
    writeBundle(options) {
      const outDir = options.dir ? path.resolve(options.dir) : path.resolve(import.meta.dirname, "dist");
      for (const directory of PDFJS_ASSET_DIRECTORIES) {
        fs.cpSync(
          path.join(pdfjsRoot, directory),
          path.join(outDir, "pdfjs-assets", pdfjsVersion, directory),
          { recursive: true },
        );
      }
    },
  };
}

export default defineConfig({
  plugins: [wordkeepPdfjsAssets(), react(), tailwindcss(), ...(analyze ? [visualizer({ filename: "stats.html", gzipSize: true, brotliSize: true })] : [])],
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
