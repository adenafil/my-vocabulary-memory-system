import { beforeAll, describe, expect, test } from "bun:test";
import { InvalidCredentialsError } from "../../src/http/errors";
import { AuthService } from "../../src/modules/auth/auth.service";
import { FakeAuthRepository } from "../helpers/fake-auth-repository";

describe("AuthService", () => {
  const repository = new FakeAuthRepository();
  let passwordHash = "";

  beforeAll(async () => {
    passwordHash = await Bun.password.hash("correct horse battery staple", {
      algorithm: "argon2id",
      memoryCost: 4_096,
      timeCost: 1,
    });
    repository.users.set("owner", { id: crypto.randomUUID(), username: "owner", email: "owner@wordkeep.test", passwordHash });
  });

  test("creates and resolves a hashed server-side session", async () => {
    const service = new AuthService(repository, 3_600, () => new Date("2026-09-19T00:00:00Z"));
    const session = await service.login(" OWNER@WordKeep.test ", "correct horse battery staple");
    expect(session.user.username).toBe("owner");
    expect(repository.sessions.has(session.token)).toBeFalse();
    expect(await service.authenticate(session.token)).toEqual(session.user);
  });

  test("returns the same generic error for invalid credentials", async () => {
    const service = new AuthService(repository, 3_600);
    await expect(service.login("owner@wordkeep.test", "wrong password")).rejects.toBeInstanceOf(InvalidCredentialsError);
    await expect(service.login("missing@wordkeep.test", "wrong password")).rejects.toBeInstanceOf(InvalidCredentialsError);
  });

  test("rejects a session after its absolute expiry", async () => {
    let currentTime = new Date("2026-09-19T00:00:00Z");
    const service = new AuthService(repository, 60, () => currentTime);
    const session = await service.login("owner@wordkeep.test", "correct horse battery staple");

    currentTime = new Date("2026-09-19T00:01:01Z");
    expect(await service.authenticate(session.token)).toBeNull();
  });
});
