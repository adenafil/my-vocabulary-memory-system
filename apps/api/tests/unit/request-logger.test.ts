import { expect, test } from "bun:test";
import { Hono } from "hono";
import { requestContext, type AppVariables } from "../../src/http/request-context";
import { requestLogger } from "../../src/http/request-logger";

test("request logger records metadata without sensitive headers or body", async () => {
  const entries: string[] = [];
  const app = new Hono<{ Variables: AppVariables }>();
  app.use("*", requestContext);
  app.use("*", requestLogger((entry) => entries.push(entry)));
  app.post("/login", (context) => context.json({ ok: true }));

  await app.request("/login", {
    method: "POST",
    headers: { authorization: "Bearer secret", cookie: "session=secret" },
    body: JSON.stringify({ password: "secret-password" }),
  });

  expect(entries).toHaveLength(1);
  expect(entries[0]).toContain('"path":"/login"');
  expect(entries[0]).not.toContain("secret");
  expect(entries[0]).not.toContain("authorization");
  expect(entries[0]).not.toContain("cookie");
});
