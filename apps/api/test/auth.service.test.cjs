const test = require("node:test");
const assert = require("node:assert/strict");
const { AuthService } = require("../dist/auth/auth.service.js");

function makePrisma() {
  const state = { userCreate: null, sessionCreate: null, account: null };
  const prisma = {
    account: { findUnique: async () => state.account },
    user: {
      create: async ({ data }) => {
        state.userCreate = data;
        state.sessionCreate = data.sessions.create;
        const account = data.accounts.create;
        state.account = {
          userId: "user_1",
          passwordHash: account.passwordHash,
          user: {
            id: "user_1",
            waslId: data.waslId,
            profile: { displayName: data.profile.create.displayName },
          },
        };
        return {
          id: "user_1",
          waslId: data.waslId,
          profile: { displayName: data.profile.create.displayName, username: null, avatarUrl: null, bio: null },
        };
      },
    },
    session: {
      create: async ({ data }) => {
        state.sessionCreate = data;
        return { id: "session_1" };
      },
    },
  };
  return { prisma, state };
}

test("register normalizes email, creates a WASL identity and stores only a password hash", async () => {
  const { prisma, state } = makePrisma();
  const auth = new AuthService(prisma, {});
  const result = await auth.register({
    email: "  USER@Example.COM ",
    password: "StrongPass123!",
    displayName: "  Wasl User  ",
    deviceName: "Test device",
    deviceType: "WEB",
  });
  assert.match(result.user.waslId, /^WASL-[A-F0-9]{12}$/);
  assert.equal(result.user.profile.displayName, "Wasl User");
  assert.equal(state.userCreate.accounts.create.providerAccountId, "user@example.com");
  assert.match(state.userCreate.accounts.create.passwordHash, /^scrypt:[^:]+:[a-f0-9]+$/);
  assert.notEqual(state.userCreate.accounts.create.passwordHash, "StrongPass123!");
  assert.equal(state.sessionCreate.refreshHash.length, 64);
  assert.notEqual(state.sessionCreate.refreshHash, result.session.token);
  assert.ok(result.session.expiresAt instanceof Date);
});

test("login creates a new hashed session for a valid password", async () => {
  const { prisma, state } = makePrisma();
  const auth = new AuthService(prisma, {});
  await auth.register({ email: "user@example.com", password: "StrongPass123!", displayName: "Wasl User" });
  const result = await auth.login({
    email: " USER@example.com ",
    password: "StrongPass123!",
    deviceName: "Second device",
    deviceType: "WEB",
  });
  assert.equal(result.user.id, "user_1");
  assert.equal(result.user.waslId, state.userCreate.waslId);
  assert.equal(state.sessionCreate.userId, "user_1");
  assert.equal(state.sessionCreate.refreshHash.length, 64);
  assert.notEqual(state.sessionCreate.refreshHash, result.session.token);
});

test("login rejects an incorrect password", async () => {
  const { prisma } = makePrisma();
  const auth = new AuthService(prisma, {});
  await auth.register({ email: "user@example.com", password: "StrongPass123!", displayName: "Wasl User" });
  await assert.rejects(
    auth.login({ email: "user@example.com", password: "WrongPass123!" }),
    (error) => error && error.status === 401,
  );
});
