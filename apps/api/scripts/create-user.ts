import { getConfig } from "../src/config/env";
import { createDatabase } from "../src/db/client";
import { DrizzleAuthRepository } from "../src/modules/auth/auth.repository";
import { readPasswordTwice } from "../src/modules/auth/password-prompt";
import {
  assertValidPassword,
  createOwner,
  CREATE_USAGE,
  parseEmailArg,
  parseOptionalUsernameArg,
} from "../src/modules/auth/user-management";

let email: string;
let username: string | undefined;
try {
  email = parseEmailArg(Bun.argv.slice(2), CREATE_USAGE);
  username = parseOptionalUsernameArg(Bun.argv.slice(2), CREATE_USAGE);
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
  const owner = await createOwner(new DrizzleAuthRepository(connection.db), email, password, username);
  console.log(`Created application owner: ${owner.username} <${owner.email}>`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await connection.client.close();
}
