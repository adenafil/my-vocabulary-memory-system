import { getConfig } from "../src/config/env";
import { createDatabase } from "../src/db/client";
import { DrizzleAuthRepository } from "../src/modules/auth/auth.repository";
import { parseEmailArg, setUserEmail, SET_EMAIL_USAGE } from "../src/modules/auth/user-management";

let email: string;
try {
  email = parseEmailArg(Bun.argv.slice(2), SET_EMAIL_USAGE);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

const connection = createDatabase(getConfig());

try {
  const owner = await setUserEmail(new DrizzleAuthRepository(connection.db), email);
  console.log(`Sign-in address for ${owner.username} is now <${owner.email}>.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await connection.client.close();
}
