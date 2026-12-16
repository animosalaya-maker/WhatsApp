# WASL Mobile

React Native + Expo client for Android and iOS.

## Setup

From the repository root:

```bash
npm install
npm run dev:mobile
```

Set `EXPO_PUBLIC_API_URL` to the reachable WASL API origin including `/api`, for example:

```env
EXPO_PUBLIC_API_URL=https://api.example.com/api
```

For a physical phone, do not use `localhost`: use the LAN address of your development machine or the public HTTPS API URL. The mobile app uses the existing email/password auth, session, profile, conversations, message-history and Socket.IO messaging endpoints.

## Current scope

- Email/password registration and login
- Securely isolated app storage for the session token via AsyncStorage
- WASL ID display and direct conversation creation
- Conversation list and message history
- HTTP message sending and Socket.IO live message reception
- Logout and responsive Android/iOS layouts

OAuth, phone verification, media attachments, push notifications and end-to-end encryption are not implemented in this client yet.
