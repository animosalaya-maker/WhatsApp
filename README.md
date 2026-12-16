# WASL

WASL is a self-hosted communication platform. The project is developed in this repository and targets Android, iOS, and Web.

## Repository layout
- `apps/api`: NestJS API and Prisma data model
- `apps/web`: planned Next.js web client
- `apps/mobile`: planned React Native + Expo client
- `brand/`: visual identity assets
- `docs/`: product and engineering documentation

## Local API development
Requirements: Node.js 20+, npm 10+, Docker Compose.

1. Copy `.env.example` to `.env`.
2. Start dependencies: `docker compose up -d`.
3. Install packages: `npm install`.
4. Generate Prisma client: `npm run db:generate`.
5. Start API: `npm run dev:api`.
6. Health check: `http://localhost:4000/api/health`.

Database migrations will be added with the first implemented account workflow. Never commit real credentials.

## Hosting
Production is intended for the existing Hetzner server, managed through Coolify. Core services are self-hosted; no paid external SaaS is required for the initial API foundation.
