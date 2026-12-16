# WASL Phase 01 API

All endpoints are prefixed with `/api`.

## Public authentication
- `POST /auth/register` — create an email account, profile, permanent WASL ID and first device session.
- `POST /auth/login` — verify email/password and create a new device session.

Registration body:
```json
{
  "email": "person@example.com",
  "password": "use-a-long-unique-password",
  "displayName": "WASL User",
  "deviceName": "My phone",
  "deviceType": "mobile"
}
```

Login body:
```json
{
  "email": "person@example.com",
  "password": "use-a-long-unique-password",
  "deviceName": "My phone",
  "deviceType": "mobile"
}
```

Successful authentication returns a session token. Store it securely on the client and send it as `Authorization: Bearer <token>`. Never log or expose it.

## Authenticated account endpoints
- `GET /me` — current account and profile.
- `PATCH /me/profile` — update display name, username, bio, avatar URL or cover URL.
- `GET /sessions` — list active devices; current session is marked.
- `DELETE /sessions/current` — sign out this device.
- `DELETE /sessions/:id` — revoke a selected device session.

A user can only inspect or revoke sessions belonging to their own account. Revoking another device does not sign out the current device.
