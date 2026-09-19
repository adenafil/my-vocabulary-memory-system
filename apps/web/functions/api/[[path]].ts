interface Env {
  API_ORIGIN: string;
}

const requestHeadersToRemove = ["host", "cf-connecting-ip", "cf-ipcountry", "cf-ray", "cf-visitor"];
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

  const incoming = new URL(request.url);
  const target = new URL(incoming.pathname + incoming.search, origin);
  const headers = new Headers(request.headers);
  requestHeadersToRemove.forEach(header => headers.delete(header));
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
