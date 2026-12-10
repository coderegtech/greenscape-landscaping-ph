# Developer console

`apps/developer` · local http://localhost:3003 · production `developer.<domain>`

Technical monitoring, kept apart from the admin console. It has its own sign-in page and, on its own host, its own
session. Access needs `system.monitor`, which only **super_admin** holds (reserved: it cannot be added to a custom role).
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

Counters live in Redis (24 hours for traffic, 8 days for daily totals). Business pages, including the audit log, stay in
the [admin console](../admin/system.md).

## Deploying

Image: `apps/developer/Dockerfile` (or the `developer` target of the root `Dockerfile`), port 3003, probe `/api/health`.
Set `DEVELOPER_URL` on the API and add that origin to `CORS_ORIGINS`. The compose stacks need `DEVELOPER_URL`, and
`docker-compose.production.yml` also `DEVELOPER_HOST`.
