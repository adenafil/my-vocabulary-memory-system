import { describe, expect, test } from "bun:test";
import { InvalidCredentialsError } from "../../src/http/errors";
import { AuthService } from "../../src/modules/auth/auth.service";
import { normalizeEmail } from "../../src/modules/auth/email";
import {
  assertValidPassword,
  createOwner,
  normalizeUsername,
  parseEmailArg,
  parseUsernameArg,
  resetUserPassword,
  setUserEmail,
} from "../../src/modules/auth/user-management";
import { FakeAuthRepository } from "../helpers/fake-auth-repository";

const OWNER_EMAIL = "owner@wordkeep.test";

describe("user management CLI helpers", () => {
  test("normalizes emails the same way login does", () => {
    expect(normalizeEmail(" Owner@WordKeep.test ")).toBe("owner@wordkeep.test");
  });

  test("normalizes usernames the same way login did", () => {
    expect(normalizeUsername(" OWNER ")).toBe("owner");
    expect(normalizeUsername("Ade")).toBe("ade");
  });

  test("parses --email in both flag styles and rejects invalid addresses", () => {
    expect(parseEmailArg(["--email=owner@wordkeep.test"], "usage")).toBe(OWNER_EMAIL);
    expect(parseEmailArg(["--email", "OWNER@wordkeep.test"], "usage")).toBe(OWNER_EMAIL);
    expect(() => parseEmailArg(["--email=not-an-email"], "usage")).toThrow("valid email");
  });

  test("parses --username in both flag styles", () => {
    expect(parseUsernameArg(["--username=ade"], "usage")).toBe("ade");
    expect(parseUsernameArg(["--username", "ade"], "usage")).toBe("ade");
  });

  test("requires --username", () => {
    expect(() => parseUsernameArg([], "usage")).toThrow("Username is required");
    expect(() => parseUsernameArg(["--username"], "usage")).toThrow("Missing value");
    expect(() => parseUsernameArg(["--username="], "usage")).toThrow("Missing value");
  });

  test("refuses passwords passed as command-line arguments", () => {
    expect(() => parseEmailArg(["--email=owner@wordkeep.test", "--password=secret123456"], "usage")).toThrow(
      "Refusing password via command-line arguments",
    );
    expect(() => parseUsernameArg(["--username=ade", "-p", "secret123456"], "usage")).toThrow(
      "Refusing password via command-line arguments",
    );
  });

  test("enforces password length accepted by the login API", () => {
    expect(() => assertValidPassword("short-11-ch")).toThrow("at least 12 characters");
    expect(() => assertValidPassword("long-enough-password")).not.toThrow();
    expect(() => assertValidPassword("x".repeat(1_025))).toThrow("at most 1024 characters");
  });

  test("creates the first owner with a normalized email and verifiable hash", async () => {
    const repository = new FakeAuthRepository();
    const owner = await createOwner(repository, " OWNER@WordKeep.test ", "long-enough-password");
    expect(owner.username).toBe("owner");
    expect(owner.email).toBe(OWNER_EMAIL);
    const stored = await repository.findUserByEmail(OWNER_EMAIL);
    expect(stored?.username).toBe("owner");
    expect(stored?.passwordHash).not.toContain("long-enough-password");
    expect(await Bun.password.verify("long-enough-password", stored!.passwordHash)).toBe(true);
  });

  test("derives the display name from the email or accepts an explicit one", async () => {
    const derived = new FakeAuthRepository();
    expect((await createOwner(derived, OWNER_EMAIL, "long-enough-password")).username).toBe("owner");

    const explicit = new FakeAuthRepository();
    const owner = await createOwner(explicit, "ade@wordkeep.test", "long-enough-password", " Ade ");
    expect(owner.username).toBe("ade");
  });

  test("refuses to create a second user", async () => {
    const repository = new FakeAuthRepository();
    await createOwner(repository, OWNER_EMAIL, "long-enough-password");
    await expect(createOwner(repository, "someone@wordkeep.test", "another-long-password")).rejects.toThrow(
      "A user already exists",
    );
  });

  test("rejects short passwords without touching the repository", async () => {
    const repository = new FakeAuthRepository();
    await expect(createOwner(repository, OWNER_EMAIL, "short")).rejects.toThrow("at least 12 characters");
    expect(await repository.countUsers()).toBe(0);
  });

  test("resets the password and revokes only that user's sessions", async () => {
    const repository = new FakeAuthRepository();
    await createOwner(repository, OWNER_EMAIL, "original-long-password");
    const otherId = crypto.randomUUID();
    repository.users.set("other", {
      id: otherId,
      username: "other",
      email: "other@wordkeep.test",
      passwordHash: "other-hash",
    });

    const authService = new AuthService(repository, 3_600);
    const ownerSession = await authService.login("OWNER@wordkeep.test", "original-long-password");
    await repository.createSession({
      id: crypto.randomUUID(),
      userId: otherId,
      tokenHash: "other-session",
      expiresAt: new Date(Date.now() + 3_600_000),
    });

    const owner = await resetUserPassword(repository, " OWNER@WordKeep.test ", "brand-new-long-password");
    expect(owner.email).toBe(OWNER_EMAIL);

    const updated = (await repository.findUserByEmail(OWNER_EMAIL))!;
    expect(await Bun.password.verify("brand-new-long-password", updated.passwordHash)).toBe(true);
    expect(await Bun.password.verify("original-long-password", updated.passwordHash)).toBe(false);
    expect(await authService.authenticate(ownerSession.token)).toBeNull();
    await expect(authService.login(OWNER_EMAIL, "original-long-password")).rejects.toBeInstanceOf(
      InvalidCredentialsError,
    );
    expect(repository.sessions.has("other-session")).toBe(true);
    expect((await authService.login(OWNER_EMAIL, "brand-new-long-password")).user.username).toBe("owner");
  });

  test("rejects resets for unknown users", async () => {
    const repository = new FakeAuthRepository();
    await expect(resetUserPassword(repository, "ghost@wordkeep.test", "brand-new-long-password")).rejects.toThrow(
      'No user signs in with "ghost@wordkeep.test"',
    );
  });

  test("backfills the sign-in address for the single owner", async () => {
    const repository = new FakeAuthRepository();
    await createOwner(repository, "old@wordkeep.test", "long-enough-password");
    const owner = await setUserEmail(repository, " NEW@WordKeep.test ");
    expect(owner.email).toBe("new@wordkeep.test");
    expect(await repository.findUserByEmail("old@wordkeep.test")).toBeNull();
    expect(await repository.findUserByEmail("new@wordkeep.test")).not.toBeNull();
  });
});
