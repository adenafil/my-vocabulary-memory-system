import { getConfig } from "../src/config/env";
import { createDatabase } from "../src/db/client";
import { DrizzleAuthRepository } from "../src/modules/auth/auth.repository";
import { createOwner } from "../src/modules/auth/user-management";

const email = Bun.env.BOOTSTRAP_EMAIL;
const username = Bun.env.BOOTSTRAP_USERNAME;
const password = Bun.env.BOOTSTRAP_PASSWORD;

if (!email || !password) {
  throw new Error("BOOTSTRAP_EMAIL and BOOTSTRAP_PASSWORD are required for this one-time command.");
}

console.warn("user:bootstrap is deprecated. Use `bun run user:create --email=<address>` instead.");

const config = getConfig();
const connection = createDatabase(config);
const repository = new DrizzleAuthRepository(connection.db);

try {
  const owner = await createOwner(repository, email, password, username);
  console.log(`Created application owner: ${owner.username} <${owner.email}>`);
} finally {
  await connection.client.close();
}
