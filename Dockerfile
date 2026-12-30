# syntax=docker/dockerfile:1
# AllOTP web — multi-stage build with Next.js standalone output.
# Used by Dokploy (Application → Dockerfile) or docker-compose.prod.yml.
# Secrets are NEVER baked in: .env* is dockerignored; runtime env comes from
# Dokploy's env vars / Doppler at container start.

# ---------- Stage 1: install deps ----------
FROM node:22-alpine AS deps
RUN corepack enable
WORKDIR /app
# Workspace manifests first (layer-cached; lockfile-verified install)
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/db/package.json ./packages/db/
COPY packages/providers/package.json ./packages/providers/
COPY apps/worker/package.json ./apps/worker/
RUN pnpm install --frozen-lockfile --ignore-scripts

# ---------- Stage 2: build ----------
FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
# pnpm keeps workspace deps in per-package node_modules (strict symlinks)
COPY --from=deps /app/packages/db/node_modules ./packages/db/node_modules
COPY --from=deps /app/packages/providers/node_modules ./packages/providers/node_modules
COPY --from=deps /app/apps/worker/node_modules ./apps/worker/node_modules
COPY . .
# Build-time placeholders for module-evaluated secrets. The REAL values are
# injected at runtime (docker run -e / Dokploy env) and override these.
ENV BETTER_AUTH_SECRET=build-time-placeholder \
    TURNSTILE_SECRET_KEY=build-time-placeholder
RUN pnpm run build

# ---------- Stage 3: runner ----------
FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0
RUN addgroup -S app && adduser -S app -G app
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
USER app
EXPOSE 3000
CMD ["node", "server.js"]