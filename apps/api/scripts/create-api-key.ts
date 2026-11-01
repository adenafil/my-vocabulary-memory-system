import { getConfig } from "../src/config/env";
import { createDatabase } from "../src/db/client";
import { DrizzleApiKeyRepository } from "../src/modules/auth/api-key.repository";
import { ApiKeyService } from "../src/modules/auth/api-key.service";
import { DrizzleAuthRepository } from "../src/modules/auth/auth.repository";

const USAGE = [
  "Usage: bun run api-key:create --username=<name> [--label=<text>] [--expires-in-days=<1-365>]",
  "",
  "The token is printed once. Store it on the phone as WORDKEEP_API_KEY.",
].join("\n");

const flags = parseFlags(Bun.argv.slice(2));
const username = flags.username?.trim().toLocaleLowerCase("en-US");
if (!username) {
  console.error(USAGE);
  process.exit(1);
}

const label = flags.label?.trim() || "Termux";
const expiresInDays = flags["expires-in-days"] === undefined
  ? undefined
  : Number.parseInt(flags["expires-in-days"], 10);
if (expiresInDays !== undefined && (!Number.isInteger(expiresInDays) || expiresInDays < 1 || expiresInDays > 365)) {
  console.error("--expires-in-days must be an integer between 1 and 365.");
  process.exit(1);
}

const connection = createDatabase(getConfig());

try {
  const user = await new DrizzleAuthRepository(connection.db).findUserByUsername(username);
  if (!user) throw new Error(`No user named "${username}".`);

  const service = new ApiKeyService(new DrizzleApiKeyRepository(connection.db));
  const created = await service.create(user.id, {
    name: label,
    ...(expiresInDays === undefined ? {} : { expiresInDays }),
  });

  console.log(`Created API key "${created.key.name}" for ${user.username}.`);
  console.log("");
  console.log("Token (shown once):");
  console.log(created.token);
  console.log("");
  console.log("Tip: you can also create and revoke keys in the web app under Account → Termux API keys.");
  console.log("");
  console.log("On the phone:");
  console.log("  export WORDKEEP_API_BASE=<your API origin, e.g. https://api.wordkeep.my.id>");
  console.log(`  export WORDKEEP_API_KEY=${created.token}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  await connection.client.close();
}

function parseFlags(args: string[]): Record<string, string> {
  const parsed: Record<string, string> = {};
  for (const argument of args) {
    if (!argument.startsWith("--")) continue;
    const [key, ...rest] = argument.slice(2).split("=");
    if (!key) continue;
    parsed[key] = rest.join("=");
  }
  return parsed;
}
