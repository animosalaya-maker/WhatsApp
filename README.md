# WASL

WASL is a self-hosted communication platform. The project is developed in this repository and targets Android, iOS, and Web.

## Repository layout
- `apps/api`: NestJS API, account endpoints, Prisma data model and Socket.IO messaging gateway
- `apps/web`: responsive Next.js web client
- `apps/mobile`: React Native + Expo client
- `brand/`: visual identity assets
- `docs/`: product and engineering documentation

## Local development
Requirements: Node.js 20+, npm 10+, Docker Compose.

1. Copy `.env.example` to `.env`.
2. Start PostgreSQL and Redis: `docker compose up -d`.
3. Install dependencies: `npm install`.
4. Generate Prisma client: `npm run db:generate`.
5. Apply migrations: `npm run db:migrate`.
6. Start API in one terminal: `npm run dev:api`.
7. Start web in another terminal: `npm run dev:web`.
8. Open `http://localhost:3000`. API health: `http://localhost:4000/api/health`.

Set `NEXT_PUBLIC_API_URL` to the public API origin when the web client is hosted separately. Configure API CORS for the web origin in production.

Never commit real credentials or session tokens.

## Hosting
Production is intended for the existing Hetzner server, managed through Coolify. Core services are self-hosted; no paid external SaaS is required for the initial API foundation. Configure a persistent Coolify volume mounted at `/var/lib/wasl/media` and set `MEDIA_STORAGE_DIR=/var/lib/wasl/media` on the API service before accepting uploads. Apply Prisma migrations during deployment. This repository change does not itself deploy or modify the Hetzner server.
