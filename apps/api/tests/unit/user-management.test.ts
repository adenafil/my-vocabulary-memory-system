import { describe, expect, test } from "bun:test";
import { InvalidCredentialsError } from "../../src/http/errors";
import { AuthService } from "../../src/modules/auth/auth.service";
import {
  assertValidPassword,
  createOwner,
  normalizeUsername,
  parseUsernameArg,
  resetUserPassword,
} from "../../src/modules/auth/user-management";
import { FakeAuthRepository } from "../helpers/fake-auth-repository";

describe("user management CLI helpers", () => {
  test("normalizes usernames the same way login does", () => {
    expect(normalizeUsername(" OWNER ")).toBe("owner");
    expect(normalizeUsername("Ade")).toBe("ade");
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
    expect(() => parseUsernameArg(["--username=ade", "--password=secret123456"], "usage")).toThrow(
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

  test("creates the first owner with a normalized name and verifiable hash", async () => {
    const repository = new FakeAuthRepository();
    const username = await createOwner(repository, " Ade ", "long-enough-password");
    expect(username).toBe("ade");
    const stored = await repository.findUserByUsername("ade");
    expect(stored?.username).toBe("ade");
    expect(stored?.passwordHash).not.toContain("long-enough-password");
    expect(await Bun.password.verify("long-enough-password", stored!.passwordHash)).toBe(true);
  });

  test("refuses to create a second user", async () => {
    const repository = new FakeAuthRepository();
    await createOwner(repository, "owner", "long-enough-password");
    await expect(createOwner(repository, "someone", "another-long-password")).rejects.toThrow(
      "A user already exists",
    );
  });

  test("rejects short passwords without touching the repository", async () => {
    const repository = new FakeAuthRepository();
    await expect(createOwner(repository, "owner", "short")).rejects.toThrow("at least 12 characters");
    expect(await repository.countUsers()).toBe(0);
  });

  test("resets the password and revokes only that user's sessions", async () => {
    const repository = new FakeAuthRepository();
    await createOwner(repository, "owner", "original-long-password");
    const otherId = crypto.randomUUID();
    repository.users.set("other", { id: otherId, username: "other", passwordHash: "other-hash" });

    const authService = new AuthService(repository, 3_600);
    const ownerSession = await authService.login("owner", "original-long-password");
    await repository.createSession({
      id: crypto.randomUUID(),
      userId: otherId,
      tokenHash: "other-session",
      expiresAt: new Date(Date.now() + 3_600_000),
    });

    const username = await resetUserPassword(repository, "OWNER", "brand-new-long-password");
    expect(username).toBe("owner");

    const updated = (await repository.findUserByUsername("owner"))!;
    expect(await Bun.password.verify("brand-new-long-password", updated.passwordHash)).toBe(true);
    expect(await Bun.password.verify("original-long-password", updated.passwordHash)).toBe(false);
    expect(await authService.authenticate(ownerSession.token)).toBeNull();
    await expect(authService.login("owner", "original-long-password")).rejects.toBeInstanceOf(
      InvalidCredentialsError,
    );
    expect(repository.sessions.has("other-session")).toBe(true);
    expect((await authService.login("owner", "brand-new-long-password")).user.username).toBe("owner");
  });

  test("rejects resets for unknown users", async () => {
    const repository = new FakeAuthRepository();
    await expect(resetUserPassword(repository, "ghost", "brand-new-long-password")).rejects.toThrow(
      'User "ghost" was not found',
    );
  });
});
