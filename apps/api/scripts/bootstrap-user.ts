import { getConfig } from "../src/config/env";
import { createDatabase } from "../src/db/client";
import { DrizzleAuthRepository } from "../src/modules/auth/auth.repository";
import { createOwner } from "../src/modules/auth/user-management";

const usernameInput = Bun.env.BOOTSTRAP_USERNAME;
const password = Bun.env.BOOTSTRAP_PASSWORD;

if (!usernameInput || !password) {
  throw new Error("BOOTSTRAP_USERNAME and BOOTSTRAP_PASSWORD are required for this one-time command.");
}

console.warn("user:bootstrap is deprecated. Use `bun run user:create --username=<name>` instead.");

const config = getConfig();
const connection = createDatabase(config);
const repository = new DrizzleAuthRepository(connection.db);

try {
  const username = await createOwner(repository, usernameInput, password);
  console.log(`Created application owner: ${username}`);
} finally {
  await connection.client.close();
}
