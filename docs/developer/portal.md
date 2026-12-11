# Developer console

`apps/developer` · local http://localhost:3003 · production `developer.<domain>`

Technical monitoring, kept apart from the admin console. It has its own sign-in page and, on its own host, its own
session. Access needs `system.monitor`, held by the built-in **developer** role and by super_admin (reserved: it cannot be added to a
custom role). The developer role opens this console and nothing else in the business; only a super administrator can
grant or revoke it (admin → Users, or `pnpm --filter @greenscape/database grant-role <email> developer`).
The API refuses everyone else on every route the console calls. Staff MFA applies as in the admin.

## Sign in

**URL** `/login`, then `/mfa` or `/password` when the account needs it · **Source** `apps/developer/app/login/page.tsx`

Email and password, then an authenticator app. The console always asks for it, even where `REQUIRE_STAFF_MFA` is off:
the first sign-in shows a QR code to scan, later ones ask for the 6-digit code. "Forgot password" goes to the public website.

## System overview

**URL** `/` (`?minutes=15|60|360|1440`) · **Permission** `system.monitor` and an authenticator-app session · **API**
`GET /v1/developer/system` · **Source** `apps/developer/app/(console)/page.tsx`, `apps/api/src/modules/developer/routes.ts`

- API requests, P95 response time, server error rate and uptime for the chosen range. Percentiles are approximate.
- Request traffic chart and the slowest endpoints (route patterns only, health probes not counted).
- Checks of Postgres, MongoDB, Redis, file storage and the realtime socket.
- Recent problems: server errors, failed payment webhooks and failed push notification jobs.
- Server errors and refused requests (401, 403, 429) per day for 7 days.

Counters live in Redis (24 hours for traffic, 8 days for daily totals).

Every page below needs the same two things as the overview (`system.monitor` and an authenticator-app session), is
read-only, and lives in `apps/developer/app/(console)/<page>/page.tsx` with its API in
`apps/api/src/modules/developer/sections.ts`.

## Infrastructure

**URL** `/infrastructure` · **API** `GET /v1/developer/infrastructure`

Version, size and connections of PostgreSQL, document counts and size of MongoDB, memory and clients of Redis, file
storage reachability, open realtime connections, and the process, memory and disk of the API instance that answered.

## Integrations

**URL** `/integrations` · **API** `GET /v1/developer/integrations`

Payments, Web Push, email, AI assistant and Sentry: configured or not, with 30-day webhook and push-delivery counts.
Keys are only ever "set" or "not set".

## API activity log

**URL** `/requests` (`?minutes=&method=&status=2xx|3xx|4xx|5xx&minMs=&page=`) · **API** `GET /v1/developer/requests`

The last 500 requests of the past 24 hours (health probes excluded): time, method, route pattern, status, duration and
request id. No raw paths, query strings, bodies or users are stored; a request refused before a route matched shows
`(no route)`. Search the server logs for the request id to see more.

## API documentation

**URL** `/documentation` (`?q=`) · **API** `GET /v1/developer/openapi`

Every registered operation, grouped by tag, with a download at `/openapi.json`. It works in production too, where the
public `/v1/openapi.json` is off unless `API_DOCS=true`.

## SEO audit

**URL** `/seo` · **API** `GET /v1/developer/seo`

Published website pages, services, projects and stories (up to 200 of each; shop products are not included): missing or
long descriptions, titles over 60 characters and pages hidden from search engines. It reads the CMS, it does not crawl
the live site. Editors fix these in the admin console.

## Security & audit

**URL** `/security` (`?action=&page=`) · **API** `GET /v1/developer/security`, and `/system` for the counts

Requests refused in the last 7 days (401, 403, 429) and the audit log: time, who, action and record. IP, browser and
before/after values are not sent here; the [admin console](../admin/system.md) shows an entry in full.

## Configuration

**URL** `/configuration` · **API** `GET /v1/developer/configuration`

The settings the API is running with, from a fixed list. Secrets and connection strings show only as set or not set, and
notification recipients only as a count. A new environment variable appears here only once it is added to the list.

## Not built

No data source yet, so no page: backups (nothing records them), deployment (no commit or deploy time reaches the API),
Microsoft Clarity (not installed). The realtime socket has one figure, shown under Infrastructure.

## Deploying

Image: `apps/developer/Dockerfile` (or the `developer` target of the root `Dockerfile`), port 3003, probe `/api/health`.
Set `DEVELOPER_URL` on the API and add that origin to `CORS_ORIGINS`. The compose stacks need `DEVELOPER_URL`, and
`docker-compose.production.yml` also `DEVELOPER_HOST`.
