import { getConfig } from "../src/config/env";
import { createDatabase } from "../src/db/client";
import { DrizzleAuthRepository } from "../src/modules/auth/auth.repository";

const usernameInput = Bun.env.BOOTSTRAP_USERNAME;
const password = Bun.env.BOOTSTRAP_PASSWORD;

if (!usernameInput || !password) {
  throw new Error("BOOTSTRAP_USERNAME and BOOTSTRAP_PASSWORD are required for this one-time command.");
}

if (password.length < 12) {
  throw new Error("BOOTSTRAP_PASSWORD must contain at least 12 characters.");
}

const config = getConfig();
const connection = createDatabase(config);
const repository = new DrizzleAuthRepository(connection.db);

try {
  if ((await repository.countUsers()) > 0) {
    throw new Error("A user already exists. Public or repeated bootstrap is disabled.");
  }

  const username = usernameInput.normalize("NFKC").trim().toLocaleLowerCase("en-US");
  const passwordHash = await Bun.password.hash(password, {
    algorithm: "argon2id",
    memoryCost: 19_456,
    timeCost: 2,
  });

  await repository.createUser({
    id: crypto.randomUUID(),
    username,
    passwordHash,
  });
  console.log(`Created application owner: ${username}`);
} finally {
  await connection.client.close();
}
