# WASL Mobile Client

## Implementation

The `apps/mobile` workspace contains a React Native application powered by Expo for Android and iOS. It connects to the same NestJS API and Socket.IO namespace used by the web client.

## Configuration

Set `EXPO_PUBLIC_API_URL` to the public API origin with the `/api` prefix. Example: `https://api.example.com/api`. A physical device cannot reach a developer computer through `localhost`; use a reachable LAN or HTTPS address.

## Included

- Email/password registration and login
- Persistent device session using AsyncStorage
- Current profile and WASL ID
- Direct conversations by WASL ID
- Conversation list and latest 50 messages
- HTTP send and Socket.IO real-time receive
- Read receipts sent when opening a conversation
- Session logout

## Not included yet

OAuth providers, phone/SMS verification, media upload, push notifications, voice/video calling, group conversations and end-to-end encryption remain future work. The current messaging API returns the latest 50 messages; pagination UI is not yet included in this first mobile client.
