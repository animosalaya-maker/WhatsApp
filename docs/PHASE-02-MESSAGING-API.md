# WASL Phase 02 — Messaging API foundation

All routes require `Authorization: Bearer <session-token>`.

- `POST /api/conversations/direct` — create or return a direct conversation using another user's permanent WASL ID.
- `GET /api/conversations` — list conversations for the authenticated user, including peer profile and latest message.
- `POST /api/conversations/:id/messages` — send a text message (up to 10,000 characters).
- `GET /api/conversations/:id/messages` — retrieve the latest 50 messages; pass `?before=<ISO timestamp>` for older history.

Membership is checked on every conversation read and send operation. A direct conversation key is deterministic for the two user IDs, preventing duplicate direct conversations in normal concurrent requests.

This is the initial HTTP messaging layer. Realtime delivery, read receipts, typing indicators, media messages, blocking, reporting and end-to-end encryption are subsequent implementation tasks and are not claimed as complete.
