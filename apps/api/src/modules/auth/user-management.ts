import type { AuthRepository } from "./auth.repository";

export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 1_024;

const HASH_OPTIONS = {
  algorithm: "argon2id",
  memoryCost: 19_456,
  timeCost: 2,
} as const;

export function normalizeUsername(input: string): string {
  return input.normalize("NFKC").trim().toLocaleLowerCase("en-US");
}

export function assertValidUsername(username: string, usage: string): void {
  if (!username) {
    throw new Error(`Username must not be empty. ${usage}`);
  }
  if (username.length > 100) {
    throw new Error("Username must be at most 100 characters.");
  }
}

export function assertValidPassword(password: string): void {
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Password must contain at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    throw new Error(`Password must contain at most ${MAX_PASSWORD_LENGTH} characters.`);
  }
}

const PASSWORD_ARG_NAMES = new Set(["password", "new-password", "new_password", "p"]);

export function parseUsernameArg(argv: string[], usage: string): string {
  for (const arg of argv) {
    const name = arg.replace(/^-+/, "").split("=")[0]?.toLowerCase() ?? "";
    if (PASSWORD_ARG_NAMES.has(name)) {
      throw new Error("Refusing password via command-line arguments. Type it into the hidden prompt instead.");
    }
  }

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!;
    if (arg === "--username" || arg === "-u") {
      const value = argv[index + 1];
      if (!value || value.startsWith("-")) {
        throw new Error(`Missing value for --username. ${usage}`);
      }
      return value;
    }
    if (arg.startsWith("--username=")) {
      const value = arg.slice("--username=".length);
      if (!value) {
        throw new Error(`Missing value for --username. ${usage}`);
      }
      return value;
    }
  }

  throw new Error(`Username is required. ${usage}`);
}

export async function hashPassword(password: string): Promise<string> {
  return Bun.password.hash(password, { ...HASH_OPTIONS });
}

export async function createOwner(
  repository: Pick<AuthRepository, "countUsers" | "createUser">,
  usernameInput: string,
  password: string,
): Promise<string> {
  assertValidPassword(password);
  const username = normalizeUsername(usernameInput);
  assertValidUsername(username, "Usage: bun run user:create --username=<name>");
  if ((await repository.countUsers()) > 0) {
    throw new Error("A user already exists. Public or repeated bootstrap is disabled.");
  }
  await repository.createUser({
    id: crypto.randomUUID(),
    username,
    passwordHash: await hashPassword(password),
  });
  return username;
}

export async function resetUserPassword(
  repository: AuthRepository,
  usernameInput: string,
  newPassword: string,
): Promise<string> {
  assertValidPassword(newPassword);
  const username = normalizeUsername(usernameInput);
  assertValidUsername(username, "Usage: bun run user:reset-password --username=<name>");
  const user = await repository.findUserByUsername(username);
  if (!user) {
    throw new Error(`User "${username}" was not found.`);
  }
  await repository.resetPassword(user.id, await hashPassword(newPassword));
  return username;
}
