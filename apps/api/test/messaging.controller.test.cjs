const test = require("node:test");
const assert = require("node:assert/strict");
const { MessagingController } = require("../dist/messaging/messaging.controller.js");

test("message history is limited to conversation members", async () => {
  const controller = new MessagingController({
    conversationParticipant: { findUnique: async () => null },
  }, {});
  await assert.rejects(
    controller.history({ userId: "user_1" }, "conversation_private"),
    (error) => error && error.status === 404,
  );
});

test("message history validates cursor and returns chronological page", async () => {
  const older = { id: "m1", createdAt: new Date("2026-01-01T10:00:00Z") };
  const newer = { id: "m2", createdAt: new Date("2026-01-01T11:00:00Z") };
  let query;
  const controller = new MessagingController({
    conversationParticipant: { findUnique: async () => ({ id: "membership_1" }) },
    message: { findMany: async (args) => { query = args; return [newer, older]; } },
  }, {});
  const result = await controller.history({ userId: "user_1" }, "conversation_1");
  assert.deepEqual(result.items.map((m) => m.id), ["m1", "m2"]);
  assert.equal(result.hasMore, false);
  assert.equal(query.take, 50);
  assert.equal(query.where.deletedAt, null);
  await assert.rejects(
    controller.history({ userId: "user_1" }, "conversation_1", "not-a-date"),
    (error) => error && error.status === 404,
  );
});

test("sending a message persists it, updates conversation, then broadcasts", async () => {
  const events = [];
  const saved = { id: "message_1", conversationId: "conversation_1", senderId: "user_1", body: "hello" };
  const controller = new MessagingController({
    conversationParticipant: { findUnique: async () => ({ id: "membership_1" }) },
    message: { create: async (args) => { events.push("persist"); assert.equal(args.data.body, "hello"); return saved; } },
    conversation: { update: async () => { events.push("update"); } },
  }, { broadcastMessage: (id, message) => { events.push("broadcast"); assert.equal(id, saved.conversationId); assert.equal(message, saved); } });
  const result = await controller.send({ userId: "user_1" }, "conversation_1", { body: "  hello  " });
  assert.equal(result, saved);
  assert.deepEqual(events, ["persist", "update", "broadcast"]);
});

test("sending a message to a conversation without membership is rejected", async () => {
  let created = false;
  const controller = new MessagingController({
    conversationParticipant: { findUnique: async () => null },
    message: { create: async () => { created = true; } },
  }, { broadcastMessage: () => assert.fail("must not broadcast") });
  await assert.rejects(
    controller.send({ userId: "intruder" }, "conversation_1", { body: "hello" }),
    (error) => error && error.status === 404,
  );
  assert.equal(created, false);
});

test("attachment validation uses file signatures, not client MIME or extension", () => {
  const controller = new MessagingController({}, {});
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  assert.deepEqual(controller.detectAllowedFile(png), { mimeType: "image/png", extension: "png" });
  assert.equal(controller.detectAllowedFile(Buffer.from("<script>alert(1)</script>")), null);
  assert.equal(controller.detectAllowedFile(Buffer.from("not a pdf")), null);
});
