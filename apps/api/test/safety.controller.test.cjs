const test = require("node:test");
const assert = require("node:assert/strict");
const { SafetyController } = require("../dist/profile/safety.controller.js");

test("blocking a user stores the directional block", async () => {
  let created;
  const controller = new SafetyController({
    user: { findUnique: async () => ({ id: "target", waslId: "WASL-ABCDEF123456" }) },
    userBlock: { create: async ({ data }) => { created = data; } },
  });
  const result = await controller.block({ userId: "owner" }, { targetWaslId: "WASL-ABCDEF123456" });
  assert.deepEqual(created, { blockerId: "owner", blockedId: "target" });
  assert.deepEqual(result, { ok: true, waslId: "WASL-ABCDEF123456" });
});

test("blocking yourself is rejected", async () => {
  const controller = new SafetyController({
    user: { findUnique: async () => ({ id: "owner", waslId: "WASL-ABCDEF123456" }) },
    userBlock: { create: async () => assert.fail("must not create a self block") },
  });
  await assert.rejects(
    controller.block({ userId: "owner" }, { targetWaslId: "WASL-ABCDEF123456" }),
    error => error && error.status === 400,
  );
});

test("privacy settings are created with defaults and can be updated", async () => {
  let update;
  const defaults = { lastSeenVisibility: "CONTACTS", profileVisibility: "EVERYONE", aboutVisibility: "CONTACTS", readReceipts: true };
  const controller = new SafetyController({
    userPrivacySettings: {
      upsert: async args => { update = args; return { ...defaults, ...(args.create || {}), ...(args.update || {}) }; },
    },
  });
  const result = await controller.getPrivacy({ userId: "owner" });
  assert.equal(result.readReceipts, true);
  const changed = await controller.updatePrivacy({ userId: "owner" }, { lastSeenVisibility: "NOBODY", readReceipts: false });
  assert.equal(changed.lastSeenVisibility, "NOBODY");
  assert.equal(changed.readReceipts, false);
  assert.equal(update.where.userId, "owner");
});


test("reporting the same user twice within 24 hours is rejected", async () => {
  const controller = new SafetyController({
    user: { findUnique: async () => ({ id: "target" }) },
    userReport: {
      findFirst: async () => ({ id: "existing-report" }),
      create: async () => assert.fail("duplicate report must not be created"),
    },
  });
  await assert.rejects(
    controller.report({ userId: "owner" }, { targetWaslId: "WASL-ABCDEF123456", reason: "SPAM" }),
    error => error && error.status === 409,
  );
});
