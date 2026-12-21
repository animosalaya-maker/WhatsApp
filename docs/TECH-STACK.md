# WASL technical foundation

## Approved architecture
- API: NestJS on Node.js
- Web client: Next.js
- Mobile clients: React Native + Expo
- Database: PostgreSQL with Prisma
- Realtime/cache: Redis for infrastructure and Socket.IO WebSocket gateway
- Calls: WebRTC with self-hosted STUN/TURN (later phase)
- Deployment: dedicated Hetzner server, Docker Compose and Caddy (see DEPLOYMENT.md)

## Self-hosting policy
The core product must run on infrastructure controlled by the project. Do not make Firebase, paid SMS gateways, hosted databases, hosted object storage, or paid AI APIs mandatory dependencies. Optional identity providers and push-notification ecosystems can be added later, but the core app must remain operable without them.

WASL uses a dedicated server in the existing Hetzner account. Creating it is a paid step that requires the owner's approval.

## Current foundation
The API health endpoint is GET /api/health. PostgreSQL and Redis are provided locally by docker-compose for development. HTTP messaging, authenticated Socket.IO messaging, session management, and authenticated local-filesystem attachments are implemented. Redis is not used by the code yet, so production does not run it. Production secrets are generated on the server; never commit secrets. Socket.IO multi-instance Redis adapter, WebRTC calling and end-to-end encryption are not implemented yet.
