import { getConfig } from "../src/config/env";
import { createDatabase } from "../src/db/client";
import { DrizzleAuthRepository } from "../src/modules/auth/auth.repository";
import { readPasswordTwice } from "../src/modules/auth/password-prompt";
import { assertValidPassword, parseUsernameArg, resetUserPassword } from "../src/modules/auth/user-management";

const USAGE = "Usage: bun run user:reset-password --username=<name>";

let usernameInput: string;
try {
  usernameInput = parseUsernameArg(Bun.argv.slice(2), USAGE);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

let newPassword: string;
try {
  newPassword = await readPasswordTwice("New password (12-1024 chars): ", "Confirm new password: ");
  assertValidPassword(newPassword);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

const connection = createDatabase(getConfig());

try {
  const username = await resetUserPassword(new DrizzleAuthRepository(connection.db), usernameInput, newPassword);
  console.log(`Password updated for "${username}". All sessions were revoked; log in again on every device.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await connection.client.close();
}
