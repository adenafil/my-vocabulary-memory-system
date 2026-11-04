interface Env {
  ASSETS: Fetcher;
}

const notFound = () => new Response("Asset not found", {
  status: 404,
  headers: {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  },
});

/**
 * Pages rewrites unknown paths to index.html (see `_redirects`). For hashed
 * chunks that rewrite is poisonous: the browser receives HTML, and `_headers`
 * marks `/assets/*` immutable, so a bad fallback can outlive the deploy that
 * caused it. Serve assets directly and turn that fallback into a real,
 * uncacheable 404 so Vite's preload error can recover the page.
 */
export const onRequest: PagesFunction<Env> = async ({ request, env }) => {
  const response = await env.ASSETS.fetch(request);
  if (response.status === 404) return notFound();
  // `env.ASSETS.fetch` applies `_redirects`, so a missing file arrives here as
  // a 200 HTML response rather than a 404.
  if (response.headers.get("Content-Type")?.includes("text/html")) return notFound();
  return response;
};
