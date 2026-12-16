# WASL technical foundation

## Approved architecture
- API: NestJS on Node.js
- Web client: Next.js
- Mobile clients: React Native + Expo
- Database: PostgreSQL with Prisma
- Realtime/cache: Redis for infrastructure and Socket.IO WebSocket gateway
- Calls: WebRTC with self-hosted STUN/TURN (later phase)
- Deployment: existing Hetzner server managed with Coolify

## Self-hosting policy
The core product must run on infrastructure controlled by the project. Do not make Firebase, paid SMS gateways, hosted databases, hosted object storage, or paid AI APIs mandatory dependencies. Optional identity providers and push-notification ecosystems can be added later, but the core app must remain operable without them.

Hetzner infrastructure itself may incur the user's existing hosting cost. This repository does not assume a new server purchase.

## Current foundation
The API health endpoint is GET /api/health. PostgreSQL and Redis are provided locally by docker-compose for development. HTTP messaging, authenticated Socket.IO messaging, session management, and authenticated local-filesystem attachments are implemented. Production deployment and secrets must be configured on the existing Hetzner/Coolify environment; never commit secrets. Socket.IO multi-instance Redis adapter, WebRTC calling and end-to-end encryption are not implemented yet.
