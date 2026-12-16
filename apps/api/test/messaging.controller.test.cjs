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
  assert.equal(query.take, 51);
  assert.equal(query.where.deletedAt, null);
  await assert.rejects(
    controller.history({ userId: "user_1" }, "conversation_1", "not-a-date"),
    (error) => error && error.status === 400,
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


test("attachment upload stores a signature-validated file and broadcasts after commit", async () => {
  const fs = require("node:fs/promises");
  const os = require("node:os");
  const path = require("node:path");
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "wasl-media-"));
  const previous = process.env.MEDIA_STORAGE_DIR;
  process.env.MEDIA_STORAGE_DIR = root;
  const events = [];
  const message = { id: "message_file", conversationId: "conversation_1", senderId: "user_1", body: "[attachment]" };
  const attachment = { id: "attachment_1", originalName: "photo.png", mimeType: "image/png", size: 9 };
  const controller = new MessagingController({
    conversationParticipant: { findUnique: async () => ({ id: "membership_1" }) },
    $transaction: async (callback) => callback({
      message: { create: async () => message },
      messageAttachment: { create: async ({ data }) => { assert.equal(data.mimeType, "image/png"); assert.match(data.sha256, /^[a-f0-9]{64}$/); return attachment; } },
      conversation: { update: async () => events.push("conversation-updated") },
    }),
  }, { broadcastMessage: (_id, payload) => { events.push("broadcast"); assert.equal(payload.attachment, attachment); } });
  try {
    const buffer = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const result = await controller.uploadAttachment(
      { userId: "user_1" },
      "conversation_1",
      { buffer, originalname: "../../photo.png", mimetype: "text/html", size: buffer.length },
    );
    assert.equal(result.message, message);
    assert.equal(result.attachment, attachment);
    assert.deepEqual(events, ["conversation-updated", "broadcast"]);
    const files = await fs.readdir(root);
    assert.equal(files.length, 1);
    assert.match(files[0], /^[0-9a-f-]+\.png$/);
    assert.deepEqual(await fs.readFile(path.join(root, files[0])), buffer);
  } finally {
    if (previous === undefined) delete process.env.MEDIA_STORAGE_DIR;
    else process.env.MEDIA_STORAGE_DIR = previous;
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("attachment download rejects non-members and does not disclose attachment existence", async () => {
  let queried = false;
  const controller = new MessagingController({
    conversationParticipant: { findUnique: async () => null },
    messageAttachment: { findFirst: async () => { queried = true; return null; } },
  }, {});
  await assert.rejects(
    controller.downloadAttachment({ userId: "intruder" }, "private_conversation", "secret_attachment"),
    (error) => error && error.status === 404,
  );
  assert.equal(queried, false);
});

test("attachment download returns not found when attachment is absent from the member conversation", async () => {
  const controller = new MessagingController({
    conversationParticipant: { findUnique: async () => ({ id: "membership_1" }) },
    messageAttachment: { findFirst: async () => null },
  }, {});
  await assert.rejects(
    controller.downloadAttachment({ userId: "user_1" }, "conversation_1", "missing_attachment"),
    (error) => error && error.status === 404,
  );
});


test("editing a message is restricted to its author and broadcasts the update", async () => {
  const events = [];
  const saved = { id: "m1", conversationId: "c1", senderId: "u1", body: "updated", editedAt: new Date() };
  const controller = new MessagingController({
    conversationParticipant: { findUnique: async () => ({ id: "member" }) },
    message: {
      findFirst: async (args) => { assert.deepEqual(args.where, { id: "m1", conversationId: "c1", senderId: "u1", deletedAt: null }); return { id: "m1" }; },
      update: async (args) => { assert.equal(args.data.body, "updated"); assert.ok(args.data.editedAt instanceof Date); return saved; },
    },
  }, { broadcastMessageUpdated: (id, message) => { events.push("broadcast"); assert.equal(id, "c1"); assert.equal(message, saved); } });
  assert.equal(await controller.editMessage({ userId: "u1" }, "c1", "m1", { body: " updated " }), saved);
  assert.deepEqual(events, ["broadcast"]);
});

test("editing another user's message is rejected without modifying it", async () => {
  let updated = false;
  const controller = new MessagingController({
    conversationParticipant: { findUnique: async () => ({ id: "member" }) },
    message: { findFirst: async () => null, update: async () => { updated = true; } },
  }, { broadcastMessageUpdated: () => assert.fail("must not broadcast") });
  await assert.rejects(
    controller.editMessage({ userId: "intruder" }, "c1", "m1", { body: "tampered" }),
    (error) => error && error.status === 404,
  );
  assert.equal(updated, false);
});

test("deleting a message soft-deletes it and broadcasts the deletion", async () => {
  let updateArgs;
  const events = [];
  const saved = { id: "m1", conversationId: "c1", senderId: "u1", body: "This message was deleted.", deletedAt: new Date() };
  const controller = new MessagingController({
    conversationParticipant: { findUnique: async () => ({ id: "member" }) },
    message: {
      findFirst: async () => ({ id: "m1" }),
      update: async (args) => { updateArgs = args; return saved; },
    },
  }, { broadcastMessageDeleted: (id, payload) => { events.push(payload); assert.equal(id, "c1"); } });
  const result = await controller.deleteMessage({ userId: "u1" }, "c1", "m1");
  assert.equal(result.ok, true);
  assert.equal(updateArgs.where.id, "m1");
  assert.equal(updateArgs.data.body, "This message was deleted.");
  assert.ok(updateArgs.data.deletedAt instanceof Date);
  assert.equal(events[0].id, "m1");
});
