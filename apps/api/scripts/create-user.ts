import { getConfig } from "../src/config/env";
import { createDatabase } from "../src/db/client";
import { DrizzleAuthRepository } from "../src/modules/auth/auth.repository";
import { readPasswordTwice } from "../src/modules/auth/password-prompt";
import { assertValidPassword, createOwner, parseUsernameArg } from "../src/modules/auth/user-management";

const USAGE = "Usage: bun run user:create --username=<name>";

let usernameInput: string;
try {
  usernameInput = parseUsernameArg(Bun.argv.slice(2), USAGE);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

let password: string;
try {
  password = await readPasswordTwice("Password (12-1024 chars): ", "Confirm password: ");
  assertValidPassword(password);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

const connection = createDatabase(getConfig());

try {
  const username = await createOwner(new DrizzleAuthRepository(connection.db), usernameInput, password);
  console.log(`Created application owner: ${username}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await connection.client.close();
}
