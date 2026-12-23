# Build context: repository root.
FROM node:22-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app

FROM base AS build
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/mobile/package.json apps/mobile/
RUN npm ci --workspace @wasl/api --no-audit --no-fund
COPY apps/api apps/api
RUN npm run db:generate && npm run build:api

# One-shot job: applies pending Prisma migrations, then exits.
FROM build AS migrate
USER node
CMD ["npm", "run", "db:migrate"]

FROM build AS production-files
RUN npm prune --omit=dev --workspace @wasl/api --no-audit --no-fund

FROM base AS runtime
ENV NODE_ENV=production PORT=4000 MEDIA_STORAGE_DIR=/var/lib/wasl/media
COPY --from=production-files /app/node_modules ./node_modules
COPY --from=production-files /app/apps/api/package.json ./apps/api/
COPY --from=production-files /app/apps/api/dist ./apps/api/dist
RUN mkdir -p /var/lib/wasl/media /var/lib/wasl/reels && chown -R node:node /var/lib/wasl
USER node
WORKDIR /app/apps/api
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:4000/api/health/ready').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "dist/main.js"]
