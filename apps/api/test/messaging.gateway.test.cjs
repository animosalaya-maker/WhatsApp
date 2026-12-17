const test = require("node:test");
const assert = require("node:assert/strict");
const { MessagingGateway } = require("../dist/messaging/messaging.gateway.js");

function socket(userId = "user_1") {
  return { id: "socket_1", data: { waslSession: { id: "session_1", userId } }, disconnect() { this.disconnected = true; } };
}

test("WebSocket message send rejects a revoked or expired session", async () => {
  const gateway = new MessagingGateway({
    session: { findFirst: async () => null },
  });
  const client = socket();
  const result = await gateway.sendMessage(client, { conversationId: "conversation_1", body: "hello" });
  assert.deepEqual(result, { ok: false, code: "UNAUTHORIZED" });
  assert.equal(client.disconnected, true);
});

test("WebSocket message send rejects non-members without creating a message", async () => {
  let created = false;
  const gateway = new MessagingGateway({
    session: { findFirst: async () => ({ id: "session_1", userId: "user_1" }) },
    conversationParticipant: { findUnique: async () => null },
    message: { create: async () => { created = true; } },
  });
  const result = await gateway.sendMessage(socket(), { conversationId: "private_conversation", body: "hello" });
  assert.deepEqual(result, { ok: false, code: "NOT_FOUND" });
  assert.equal(created, false);
});

test("WebSocket message send persists before broadcasting to the conversation room", async () => {
  const events = [];
  const message = { id: "message_1", conversationId: "conversation_1", senderId: "user_1", body: "hello" };
  const gateway = new MessagingGateway({
    session: { findFirst: async () => ({ id: "session_1", userId: "user_1" }) },
    conversationParticipant: { findUnique: async () => ({ id: "membership_1" }) },
    message: { create: async () => { events.push("persist"); return message; } },
    conversation: { update: async () => { events.push("update"); } },
  });
  gateway.server = { to: (room) => ({ emit: (event, payload) => { events.push("broadcast"); assert.equal(room, "conversation:conversation_1"); assert.equal(event, "message:new"); assert.equal(payload, message); } }) };
  const result = await gateway.sendMessage(socket(), { conversationId: "conversation_1", body: " hello " });
  assert.equal(result.ok, true);
  assert.equal(result.message, message);
  assert.deepEqual(events, ["persist", "update", "broadcast"]);
});


test("read receipts are not broadcast when the user disables them", async () => {
  const events = [];
  const gateway = new MessagingGateway({
    session: { findFirst: async () => ({ id: "session_1", userId: "user_1" }) },
    conversationParticipant: {
      findUnique: async () => ({ id: "member_1" }),
      findMany: async () => [{ userId: "user_1" }, { userId: "user_2" }],
      update: async () => undefined,
    },
    userBlock: { findFirst: async () => null },
    userPrivacySettings: { findUnique: async () => ({ readReceipts: false }) },
  });
  gateway.server = { to: () => ({ emit: () => events.push("broadcast") }) };
  const result = await gateway.markRead(socket(), { conversationId: "conversation_1" });
  assert.equal(result.ok, true);
  assert.equal(result.receiptShared, false);
  assert.deepEqual(events, []);
});


test("read receipts are broadcast to the conversation when the user allows them", async () => {
  const events = [];
  const gateway = new MessagingGateway({
    session: { findFirst: async () => ({ id: "session_1", userId: "user_1" }) },
    conversationParticipant: {
      findUnique: async () => ({ id: "member_1" }),
      findMany: async () => [{ userId: "user_1" }, { userId: "user_2" }],
      update: async ({ data }) => { assert.ok(data.lastReadAt instanceof Date); },
    },
    userBlock: { findFirst: async () => null },
    userPrivacySettings: { findUnique: async () => ({ readReceipts: true }) },
  });
  gateway.server = { to: (room) => ({ emit: (event, payload) => events.push({ room, event, payload }) }) };
  const result = await gateway.markRead(socket(), { conversationId: "conversation_1" });
  assert.equal(result.ok, true);
  assert.equal(result.receiptShared, true);
  assert.equal(events.length, 1);
  assert.equal(events[0].room, "conversation:conversation_1");
  assert.equal(events[0].event, "message:read_receipt");
  assert.equal(events[0].payload.userId, "user_1");
  assert.ok(events[0].payload.readAt instanceof Date);
});

test("read receipts reject users who are not conversation members", async () => {
  let updated = false;
  const gateway = new MessagingGateway({
    session: { findFirst: async () => ({ id: "session_1", userId: "intruder" }) },
    conversationParticipant: { findUnique: async () => null, update: async () => { updated = true; } },
  });
  const result = await gateway.markRead(socket("intruder"), { conversationId: "private_conversation" });
  assert.deepEqual(result, { ok: false, code: "NOT_FOUND" });
  assert.equal(updated, false);
});
