import { describe, expect, test } from "bun:test";
import { createApp, type AppDependencies } from "../../src/app";
import { testConfig } from "../helpers/test-config";

const HTTP_METHODS = ["get", "post", "put", "patch", "delete", "head", "options", "trace"] as const;

type JsonObject = Record<string, unknown>;

function stub(): any {
  return new Proxy(function () {}, {
    get: (_target, property) => {
      if (property === "then") return undefined;
      if (property === Symbol.toPrimitive) return () => "";
      return stub();
    },
    apply: () => stub(),
  });
}

function createDocumentedApp() {
  const dependencies: AppDependencies = {
    config: testConfig,
    authService: stub(),
    apiKeyService: stub(),
    captureService: stub(),
    ocrService: stub(),
    termService: stub(),
    encounterService: stub(),
    captureSessionService: stub(),
    sessionTermService: stub(),
    preferenceRepository: stub(),
    statsService: stub(),
    exportService: stub(),
    reviewService: stub(),
    notificationService: stub(),
    searchService: stub(),
    subtitleImportService: stub(),
    videoImportService: stub(),
    readiness: { check: async () => true },
    writeLog: () => {},
  };
  return createApp(dependencies);
}

function toOpenApiPath(honoPath: string): string {
  return honoPath.replace(/:([A-Za-z0-9_]+)/g, "{$1}");
}

const spec = Bun.YAML.parse(
  await Bun.file(new URL("../../openapi.yml", import.meta.url)).text(),
) as JsonObject;

const paths = spec.paths as Record<string, JsonObject>;
const app = createDocumentedApp();
const registered = [...new Set(
  app.routes
    .filter((route) => route.method !== "ALL")
    .map((route) => `${route.method} ${toOpenApiPath(route.path)}`),
)].sort();

const documented = Object.entries(paths).flatMap(([path, pathItem]) =>
  HTTP_METHODS
    .filter((method) => pathItem[method] !== undefined)
    .map((method) => `${method.toUpperCase()} ${path}`),
).sort();

function resolveParameter(parameter: JsonObject): JsonObject | null {
  if (typeof parameter.$ref !== "string") return parameter;
  return resolveReference(parameter.$ref);
}

function resolveReference(reference: string): JsonObject | null {
  if (!reference.startsWith("#/")) return null;
  const parts = reference.slice(2).split("/").map((part) => decodeURIComponent(part.replace(/~1/g, "/").replace(/~0/g, "~")));
  let current: unknown = spec;
  for (const part of parts) {
    if (current === null || typeof current !== "object" || !(part in current)) return null;
    current = (current as JsonObject)[part];
  }
  return current !== null && typeof current === "object" ? current as JsonObject : null;
}

function collectReferences(value: unknown, references: string[] = []): string[] {
  if (Array.isArray(value)) {
    for (const item of value) collectReferences(item, references);
    return references;
  }
  if (value !== null && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      if (key === "$ref" && typeof child === "string") references.push(child);
      else collectReferences(child, references);
    }
  }
  return references;
}

describe("OpenAPI document", () => {
  test("declares the expected top-level metadata", () => {
    expect(spec.openapi).toBe("3.1.0");
    expect(spec.info).toMatchObject({ title: expect.any(String), version: expect.any(String) });
    expect(Array.isArray(spec.servers)).toBe(true);
    expect((spec.servers as unknown[]).length).toBeGreaterThan(0);
    expect(Array.isArray(spec.tags)).toBe(true);
  });

  test("documents exactly the routes the Hono app registers", () => {
    expect(documented).toEqual(registered);
  });

  test("gives every operation a summary, tags, a unique operationId, and responses", () => {
    const operationIds = new Map<string, string>();
    const problems: string[] = [];

    for (const [path, pathItem] of Object.entries(paths)) {
      for (const method of HTTP_METHODS) {
        const operation = pathItem[method] as JsonObject | undefined;
        if (operation === undefined) continue;
        const label = `${method.toUpperCase()} ${path}`;

        if (typeof operation.summary !== "string" || operation.summary.trim() === "") {
          problems.push(`${label} is missing a summary`);
        }
        if (!Array.isArray(operation.tags) || operation.tags.length === 0) {
          problems.push(`${label} is missing tags`);
        }
        if (typeof operation.operationId !== "string" || operation.operationId.trim() === "") {
          problems.push(`${label} is missing an operationId`);
        } else if (operationIds.has(operation.operationId)) {
          problems.push(`${label} reuses operationId ${operation.operationId} from ${operationIds.get(operation.operationId)}`);
        } else {
          operationIds.set(operation.operationId, label);
        }

        const responses = operation.responses;
        if (responses === null || typeof responses !== "object" || Object.keys(responses).length === 0) {
          problems.push(`${label} is missing responses`);
        } else if (!Object.keys(responses as JsonObject).some((code) => /^2\d\d$/.test(code))) {
          problems.push(`${label} has no success response`);
        }
      }
    }

    expect(problems).toEqual([]);
  });

  test("declares every path parameter in its operation", () => {
    const problems: string[] = [];

    for (const [path, pathItem] of Object.entries(paths)) {
      const names = [...path.matchAll(/\{([^}]+)\}/g)].map((match) => match[1]!);
      if (names.length === 0) continue;

      for (const method of HTTP_METHODS) {
        const operation = pathItem[method] as JsonObject | undefined;
        if (operation === undefined) continue;
        const declared = new Set<string>();
        const parameters = [
          ...(Array.isArray(pathItem.parameters) ? pathItem.parameters : []),
          ...(Array.isArray(operation.parameters) ? operation.parameters : []),
        ];
        for (const parameter of parameters) {
          const resolved = resolveParameter(parameter as JsonObject);
          if (resolved?.in === "path" && typeof resolved.name === "string") declared.add(resolved.name);
        }
        for (const name of names) {
          if (!declared.has(name)) problems.push(`${method.toUpperCase()} ${path} is missing path parameter ${name}`);
        }
      }
    }

    expect(problems).toEqual([]);
  });

  test("uses only declared tags", () => {
    const declared = new Set(
      (spec.tags as Array<{ name?: string }>).map((tag) => tag.name).filter((name): name is string => typeof name === "string"),
    );
    const used = new Set<string>();
    for (const pathItem of Object.values(paths)) {
      for (const method of HTTP_METHODS) {
        const operation = pathItem[method] as JsonObject | undefined;
        if (!operation || !Array.isArray(operation.tags)) continue;
        for (const tag of operation.tags) if (typeof tag === "string") used.add(tag);
      }
    }
    expect([...used].filter((tag) => !declared.has(tag))).toEqual([]);
  });

  test("resolves every local $ref", () => {
    const missing = [...new Set(collectReferences(spec))].filter((reference) => resolveReference(reference) === null);
    expect(missing).toEqual([]);
  });
});
