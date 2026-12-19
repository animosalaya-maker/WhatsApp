# WASL Phase 02 — Messaging API and realtime events

All HTTP routes require `Authorization: Bearer <session-token>`. The Socket.IO namespace is `/messaging` and accepts the same token through `auth: { token }` (preferred) or an Authorization Bearer handshake header.

## HTTP
- `POST /api/conversations/direct` — create or return a direct conversation using another user's permanent WASL ID.
- `GET /api/conversations` — list conversations for the authenticated user, including peer profile and latest message.
- `POST /api/conversations/:id/messages` — send a text message (up to 10,000 characters).
- `GET /api/conversations/:id/messages` — retrieve the latest 50 messages; pass `?before=<ISO timestamp>&beforeId=<message id>` together for older history. The cursor pair preserves a stable boundary when multiple messages share the same timestamp.

## Socket.IO client events
- `conversation:join` with `{ conversationId }` — joins only after database membership validation.
- `message:send` with `{ conversationId, body }` — validates membership, persists the message, then broadcasts `message:new`.
- `typing:start` / `typing:stop` with `{ conversationId }` — ephemeral typing broadcasts to other members after membership validation.
- `message:read` with `{ conversationId }` — persists the participant's `lastReadAt`; broadcasts `message:read_receipt` only when that user's `readReceipts` privacy setting is enabled.

## Server events
- `messaging:ready`, `messaging:error`, `message:new`, `typing:started`, `typing:stopped`, `message:read_receipt`. The mobile client updates read status for its own outgoing messages from receipts received while the chat is open.

Each socket authenticates against the same active, unexpired database session used by HTTP. Conversation room joins and every conversation event independently validate membership. Messages are stored before broadcast. Typing events are transient and are not persisted.

This phase still does not claim media messages, blocking/reporting, end-to-end encryption, push notifications, or multi-instance Redis Socket.IO adapter support. Add a shared adapter before horizontally scaling the API.
