const test = require("node:test");
const assert = require("node:assert/strict");
const { AuthService } = require("../dist/auth/auth.service.js");
const { GoogleVerifier } = require("../dist/auth/google-verifier.js");

function setup(accounts = []) {
  const created = [];
  const prisma = {
    account: { findUnique: async ({ where }) => {
      const key = where.provider_providerAccountId;
      return accounts.find((a) => a.provider === key.provider && a.providerAccountId === key.providerAccountId) ?? null;
    } },
    user: { create: async ({ data }) => { created.push(data); return { id: "new", waslId: data.waslId, profile: { displayName: data.profile.create.displayName, username: null } }; } },
    session: { create: async () => undefined },
  };
  const verifier = { verify: async () => ({ subject: "g-1", email: "a@example.com", name: "Ahmad" }) };
  return { auth: new AuthService(prisma, verifier), created };
}

test("first Google sign-in creates an account that still needs a username", async () => {
  const { auth, created } = setup();
  const result = await auth.loginWithGoogle({ idToken: "t" });
  assert.equal(created[0].accounts.create.provider, "GOOGLE");
  assert.equal(created[0].accounts.create.providerAccountId, "g-1");
  assert.equal(result.user.profile.username, null);
  assert.ok(result.session.token);
});

test("returning Google user keeps the same account", async () => {
  const { auth, created } = setup([{ provider: "GOOGLE", providerAccountId: "g-1", user: { id: "u1", waslId: "W", profile: {} } }]);
  assert.equal((await auth.loginWithGoogle({ idToken: "t" })).user.id, "u1");
  assert.equal(created.length, 0);
});

test("Google never takes over a password account with the same email", async () => {
  const { auth, created } = setup([{ provider: "EMAIL", providerAccountId: "a@example.com", user: { id: "u2" } }]);
  await assert.rejects(auth.loginWithGoogle({ idToken: "t" }), (error) => error.status === 409);
  assert.equal(created.length, 0);
});

test("forged tokens are rejected, and nothing is accepted before Google is configured", async () => {
  const previous = process.env.GOOGLE_CLIENT_ID;
  delete process.env.GOOGLE_CLIENT_ID;
  await assert.rejects(new GoogleVerifier().verify("a.b.c"), (error) => error.status === 503);
  process.env.GOOGLE_CLIENT_ID = "test.apps.googleusercontent.com";
  try { await assert.rejects(new GoogleVerifier().verify("a.b.c"), (error) => error.status === 401); }
  finally { if (previous === undefined) delete process.env.GOOGLE_CLIENT_ID; else process.env.GOOGLE_CLIENT_ID = previous; }
});
