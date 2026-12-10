# syntax=docker/dockerfile:1
# One Dockerfile for every service. Build from the repo root, one target each:
#   docker build --target api .   (also: web, admin, employee, developer, migrate)
# NEXT_PUBLIC_* are build args (baked into the bundles); secrets are runtime env only.

FROM node:24-bookworm-slim AS base
WORKDIR /app
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates openssl curl \
 && rm -rf /var/lib/apt/lists/*
RUN npm install -g pnpm@10.30.3 && npm cache clean --force
# Manifests only: the dependency layer stays cached until one changes.
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/admin/package.json apps/admin/
COPY apps/employee/package.json apps/employee/
COPY apps/developer/package.json apps/developer/
COPY packages/auth/package.json packages/auth/
COPY packages/cache/package.json packages/cache/
COPY packages/config/package.json packages/config/
COPY packages/content/package.json packages/content/
COPY packages/database/package.json packages/database/
COPY packages/storage/package.json packages/storage/
COPY packages/ui/package.json packages/ui/
COPY packages/validation/package.json packages/validation/
COPY scripts/audit/package.json scripts/audit/

# Build stages carry the whole workspace and every dev dependency; the final stages restart from `base`.
# Scripts are skipped here (database's postinstall needs its sources); the api build runs prisma generate itself.
FROM base AS dependencies
RUN --mount=type=cache,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --ignore-scripts
COPY apps apps
COPY packages packages

# ---- api: runs TypeScript through tsx (no dist); the build step only generates the Prisma client
FROM dependencies AS api-build
# prisma generate never connects; the datasource URL only has to parse.
ENV DATABASE_URL=postgresql://build:build@localhost:5432/build
RUN pnpm --filter @greenscape/database generate

# ---- Next.js apps
FROM dependencies AS frontend-build
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
ARG NEXT_PUBLIC_AUTH_GOOGLE=false
ENV NEXT_TELEMETRY_DISABLED=1 \
    NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL \
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY \
    NEXT_PUBLIC_AUTH_GOOGLE=$NEXT_PUBLIC_AUTH_GOOGLE

FROM frontend-build AS web-build
# The site pre-renders CMS pages, so NEXT_PUBLIC_API_URL must answer while this runs.
RUN pnpm --filter @greenscape/web build && rm -rf apps/web/.next/cache

FROM frontend-build AS admin-build
RUN pnpm --filter @greenscape/admin build && rm -rf apps/admin/.next/cache

FROM frontend-build AS employee-build
RUN pnpm --filter @greenscape/employee build && rm -rf apps/employee/.next/cache

FROM frontend-build AS developer-build
RUN pnpm --filter @greenscape/developer build && rm -rf apps/developer/.next/cache

# ================= runtime targets (from base, not from a build stage) =================

FROM base AS api
ENV NODE_ENV=production
RUN pnpm install --frozen-lockfile --prod --ignore-scripts --filter "@greenscape/api..."
COPY packages packages
COPY apps/api apps/api
COPY --from=api-build /app/packages/database/src/generated packages/database/src/generated
USER node
WORKDIR /app/apps/api
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4000/v1/health/live').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
# tsx is a prod dependency of the api (it runs the TypeScript sources); node is PID 1 so SIGTERM arrives.
CMD ["node", "--import", "tsx", "--enable-source-maps", "src/server.ts"]

# One-off per release: `docker compose run --rm migrate`. Needs the prisma CLI, so it extends the build stage.
FROM api-build AS migrate
USER node
WORKDIR /app/packages/database
CMD ["node", "node_modules/prisma/build/index.js", "migrate", "deploy"]

FROM base AS web
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
RUN pnpm install --frozen-lockfile --prod --ignore-scripts --filter "@greenscape/web..."
COPY apps/web/package.json apps/web/next.config.ts apps/web/
COPY apps/web/lib apps/web/lib
COPY packages packages
COPY --from=web-build --chown=node:node /app/apps/web/.next apps/web/.next
USER node
WORKDIR /app/apps/web
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "node_modules/next/dist/bin/next", "start", "-H", "0.0.0.0", "-p", "3000"]

FROM base AS admin
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
RUN pnpm install --frozen-lockfile --prod --ignore-scripts --filter "@greenscape/admin..."
COPY apps/admin/package.json apps/admin/next.config.ts apps/admin/
COPY apps/admin/lib apps/admin/lib
COPY apps/admin/public apps/admin/public
COPY packages packages
COPY --from=admin-build --chown=node:node /app/apps/admin/.next apps/admin/.next
USER node
WORKDIR /app/apps/admin
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3001/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "node_modules/next/dist/bin/next", "start", "-H", "0.0.0.0", "-p", "3001"]

FROM base AS employee
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
RUN pnpm install --frozen-lockfile --prod --ignore-scripts --filter "@greenscape/employee..."
COPY apps/employee/package.json apps/employee/next.config.ts apps/employee/
COPY apps/employee/lib apps/employee/lib
COPY apps/employee/public apps/employee/public
COPY packages packages
COPY --from=employee-build --chown=node:node /app/apps/employee/.next apps/employee/.next
USER node
WORKDIR /app/apps/employee
EXPOSE 3002
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3002/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "node_modules/next/dist/bin/next", "start", "-H", "0.0.0.0", "-p", "3002"]

FROM base AS developer
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
RUN pnpm install --frozen-lockfile --prod --ignore-scripts --filter "@greenscape/developer..."
COPY apps/developer/package.json apps/developer/next.config.ts apps/developer/
COPY apps/developer/lib apps/developer/lib
COPY packages packages
COPY --from=developer-build --chown=node:node /app/apps/developer/.next apps/developer/.next
USER node
WORKDIR /app/apps/developer
EXPOSE 3003
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3003/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "node_modules/next/dist/bin/next", "start", "-H", "0.0.0.0", "-p", "3003"]
