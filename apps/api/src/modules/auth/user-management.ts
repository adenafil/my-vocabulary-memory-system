import type { AuthRepository, UserIdentityRecord } from "./auth.repository";
import { parseEmailAddress } from "./email";

export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 1_024;

const HASH_OPTIONS = {
  algorithm: "argon2id",
  memoryCost: 19_456,
  timeCost: 2,
} as const;

const CREATE_USAGE = "Usage: bun run user:create --email=<address> [--username=<name>]";
const RESET_USAGE = "Usage: bun run user:reset-password --email=<address>";
const SET_EMAIL_USAGE = "Usage: bun run user:set-email --email=<address>";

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

function rejectPasswordArguments(argv: string[]): void {
  for (const arg of argv) {
    const name = arg.replace(/^-+/, "").split("=")[0]?.toLowerCase() ?? "";
    if (PASSWORD_ARG_NAMES.has(name)) {
      throw new Error("Refusing password via command-line arguments. Type it into the hidden prompt instead.");
    }
  }
}

function readOption(argv: string[], names: string[], usage: string): string | undefined {
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!;
    const equals = arg.startsWith("--") ? arg.indexOf("=") : -1;
    if (equals > 0 && names.includes(arg.slice(0, equals))) {
      const value = arg.slice(equals + 1);
      if (!value) {
        throw new Error(`Missing value for ${names[0]}. ${usage}`);
      }
      return value;
    }
    if (names.includes(arg)) {
      const value = argv[index + 1];
      if (!value || value.startsWith("-")) {
        throw new Error(`Missing value for ${names[0]}. ${usage}`);
      }
      return value;
    }
  }
  return undefined;
}

export function parseEmailArg(argv: string[], usage: string): string {
  rejectPasswordArguments(argv);
  const value = readOption(argv, ["--email", "-e"], usage);
  if (!value) {
    throw new Error(`Email is required. ${usage}`);
  }
  try {
    return parseEmailAddress(value);
  } catch (error) {
    throw new Error(error instanceof Error ? `${error.message} ${usage}` : `${String(error)} ${usage}`);
  }
}

export function parseUsernameArg(argv: string[], usage: string): string {
  rejectPasswordArguments(argv);
  const value = readOption(argv, ["--username", "-u"], usage);
  if (!value) {
    throw new Error(`Username is required. ${usage}`);
  }
  return value;
}

export function parseOptionalUsernameArg(argv: string[], usage: string): string | undefined {
  rejectPasswordArguments(argv);
  return readOption(argv, ["--username", "-u"], usage);
}

export async function hashPassword(password: string): Promise<string> {
  return Bun.password.hash(password, { ...HASH_OPTIONS });
}

export async function createOwner(
  repository: Pick<AuthRepository, "countUsers" | "createUser">,
  emailInput: string,
  password: string,
  usernameInput?: string,
): Promise<UserIdentityRecord> {
  assertValidPassword(password);
  const email = parseEmailAddress(emailInput);
  const username = normalizeUsername(usernameInput ?? email.split("@")[0] ?? "");
  assertValidUsername(username, CREATE_USAGE);
  if ((await repository.countUsers()) > 0) {
    throw new Error("A user already exists. Public or repeated bootstrap is disabled.");
  }
  const user = {
    id: crypto.randomUUID(),
    username,
    email,
    passwordHash: await hashPassword(password),
  };
  await repository.createUser(user);
  return { id: user.id, username, email };
}

export async function resetUserPassword(
  repository: AuthRepository,
  emailInput: string,
  newPassword: string,
): Promise<UserIdentityRecord> {
  assertValidPassword(newPassword);
  const email = parseEmailAddress(emailInput);
  const user = await repository.findUserByEmail(email);
  if (!user) {
    throw new Error(`No user signs in with "${email}".`);
  }
  await repository.resetPassword(user.id, await hashPassword(newPassword));
  return { id: user.id, username: user.username, email: user.email };
}

/** Backfill the sign-in address for the one existing owner. */
export async function setUserEmail(
  repository: AuthRepository,
  emailInput: string,
): Promise<UserIdentityRecord> {
  const email = parseEmailAddress(emailInput);
  const identities = await repository.listUserIdentities();
  if (identities.length === 0) {
    throw new Error("No user exists yet. Create the owner first.");
  }
  if (identities.length > 1) {
    throw new Error("More than one user exists. This archive is single-owner by design.");
  }
  const owner = identities[0]!;
  if (owner.email === email) {
    return owner;
  }
  await repository.updateEmail(owner.id, email);
  return { ...owner, email };
}

export { CREATE_USAGE, RESET_USAGE, SET_EMAIL_USAGE };
