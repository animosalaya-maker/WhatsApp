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
