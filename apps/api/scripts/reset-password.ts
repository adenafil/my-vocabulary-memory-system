import { getConfig } from "../src/config/env";
import { createDatabase } from "../src/db/client";
import { DrizzleAuthRepository } from "../src/modules/auth/auth.repository";
import { readPasswordTwice } from "../src/modules/auth/password-prompt";
import {
  assertValidPassword,
  parseEmailArg,
  resetUserPassword,
  RESET_USAGE,
} from "../src/modules/auth/user-management";

let email: string;
try {
  email = parseEmailArg(Bun.argv.slice(2), RESET_USAGE);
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
  const owner = await resetUserPassword(new DrizzleAuthRepository(connection.db), email, newPassword);
  console.log(`Password updated for ${owner.username} <${owner.email}>. All sessions were revoked; log in again on every device.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await connection.client.close();
}
