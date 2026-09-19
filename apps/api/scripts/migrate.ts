import { getConfig } from "../src/config/env";
import { createDatabase } from "../src/db/client";
import { runMigrations } from "../src/db/migrate";

const connection = createDatabase(getConfig());

try {
  await runMigrations(connection.db);
  console.log("Database migrations completed.");
} finally {
  await connection.client.close();
}
