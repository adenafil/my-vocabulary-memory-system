import { SQL } from "bun";
import { drizzle } from "drizzle-orm/bun-sql";
import type { AppConfig } from "../config/env";
import * as schema from "./schema";

export function createDatabase(config: Pick<AppConfig, "DATABASE_URL" | "DATABASE_POOL_SIZE">) {
  const client = new SQL({
    url: config.DATABASE_URL,
    max: config.DATABASE_POOL_SIZE,
    idleTimeout: 30,
    connectionTimeout: 10,
  });

  return {
    client,
    db: drizzle({ client, schema }),
  };
}

export type Database = ReturnType<typeof createDatabase>["db"];
