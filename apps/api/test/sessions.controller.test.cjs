const test = require("node:test");
const assert = require("node:assert/strict");
const { SessionsController } = require("../dist/sessions/sessions.controller.js");

test("logout revokes only the current session", async () => {
  let updateArgs;
  const controller = new SessionsController({
    session: { update: async (args) => { updateArgs = args; } },
  });
  await controller.logout({ id: "session_current", userId: "user_1" });
  assert.equal(updateArgs.where.id, "session_current");
  assert.equal(updateArgs.data.status, "REVOKED");
  assert.ok(updateArgs.data.revokedAt instanceof Date);
});

test("revoking a session is scoped to the authenticated user's active sessions", async () => {
  const calls = [];
  const controller = new SessionsController({
    session: {
      findFirst: async (args) => {
        calls.push(args);
        return { id: "session_other_device" };
      },
      update: async (args) => { calls.push(args); },
    },
  });
  await controller.revoke({ id: "current", userId: "user_1" }, "session_other_device");
  assert.deepEqual(calls[0].where, {
    id: "session_other_device",
    userId: "user_1",
    status: "ACTIVE",
  });
  assert.equal(calls[1].where.id, "session_other_device");
  assert.equal(calls[1].data.status, "REVOKED");
});

test("revoking an unknown or another user's session returns not found", async () => {
  const controller = new SessionsController({
    session: {
      findFirst: async () => null,
      update: async () => assert.fail("must not update a missing session"),
    },
  });
  await assert.rejects(
    controller.revoke({ id: "current", userId: "user_1" }, "foreign_session"),
    (error) => error && error.status === 404,
  );
});
