interface Env {
  API_ORIGIN: string;
  API_PROXY_SECRET: string;
}

const requestHeadersToRemove = ["host", "cf-connecting-ip", "cf-ipcountry", "cf-ray", "cf-visitor", "x-real-ip", "x-wordkeep-client-ip", "x-wordkeep-proxy-secret"];
const responseHeadersToRemove = ["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailer", "transfer-encoding", "upgrade"];

export const onRequest: PagesFunction<Env> = async ({ request, env }) => {
  let origin: URL;
  try {
    origin = new URL(env.API_ORIGIN);
  } catch {
    return Response.json({ error: { code: "PROXY_MISCONFIGURED", message: "The API proxy is not configured." } }, { status: 503 });
  }

  if (origin.protocol !== "https:" || origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash) {
    return Response.json({ error: { code: "PROXY_MISCONFIGURED", message: "The API proxy requires a clean HTTPS origin." } }, { status: 503 });
  }
  if (!env.API_PROXY_SECRET || env.API_PROXY_SECRET.length < 32) {
    return Response.json({ error: { code: "PROXY_MISCONFIGURED", message: "The API proxy authentication secret is not configured." } }, { status: 503 });
  }

  const incoming = new URL(request.url);
  const target = new URL(incoming.pathname + incoming.search, origin);
  const headers = new Headers(request.headers);
  const clientAddress = request.headers.get("cf-connecting-ip");
  requestHeadersToRemove.forEach(header => headers.delete(header));
  // For same-zone Worker subrequests, Cloudflare derives the origin-facing
  // CF-Connecting-IP from x-real-ip. Always overwrite it with the trusted
  // edge-provided address rather than forwarding a browser-supplied value.
  if (clientAddress) headers.set("x-real-ip", clientAddress);
  if (clientAddress) headers.set("x-wordkeep-client-ip", clientAddress);
  headers.set("x-wordkeep-proxy-secret", env.API_PROXY_SECRET);
  headers.set("x-forwarded-host", incoming.host);
  headers.set("x-forwarded-proto", "https");

  try {
    const upstreamRequest = new Request(target.toString(), {
      method: request.method,
      headers,
      body: request.method === "GET" || request.method === "HEAD" ? undefined : request.body,
      redirect: "manual",
    });
    const upstream = await fetch(upstreamRequest);
    const responseHeaders = new Headers(upstream.headers);
    responseHeadersToRemove.forEach(header => responseHeaders.delete(header));
    return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers: responseHeaders });
  } catch {
    return Response.json({ error: { code: "API_UNAVAILABLE", message: "The vocabulary API is temporarily unavailable." } }, { status: 503 });
  }
};
