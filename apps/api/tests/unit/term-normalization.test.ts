import { expect, test } from "bun:test";
import { normalizeTerm } from "../../src/db/schema/terms";

test("normalizes term without lemmatizing it", () => {
  expect(normalizeTerm("  SHELLED   OUT  ")).toBe("shelled out");
});
