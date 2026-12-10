# Monitoring

## Coolify monitoring (`system.monitor`: super admin)

Servers and deployments: [infrastructure/coolify.md](../infrastructure/coolify.md). The older System status screen and its
request counters were removed; use the health endpoints, logs and Sentry below.

## Admin → Audit log (`audit.read`: super admin and admin)

`GET /v1/admin/audit`, shown at `/audit`: every audited change, newest first, 50 per page, filterable by action prefix
(`user.roles`, `user.sessions`, `employee.`, ...), by who did it (email) and by record id or type. Each entry can show its
before/after values. Entries are written in the same transaction as the change and cannot be edited from the app.

## Health endpoints

- `GET /v1/health/live`: the API process is up (load balancer liveness).
- `GET /v1/health`: Postgres, MongoDB and Redis checks, version and uptime. 200 when the primary databases are up (Redis
  down = `degraded`), 503 otherwise.
- Each Next app answers `GET /api/health` for its own container probe.

## Logs and alerts

- Structured JSON logs (pino) with request ids on every line; `x-request-id` is returned to the client.
- Sentry (`SENTRY_DSN`) for unhandled API errors.
- A `security` log channel: refused requests, role changes, account provisioning, temporary passwords replaced, sessions
  revoked, identity relinks, and a `security.alert` when one client is refused repeatedly
  (`docs/security/incident-response.md`).

## Employee activity

Admin → Attendance: who is clocked in today, absent, late, missing time-outs, pending corrections and leave,
per-employee history and the attendance report (`attendance.read`, `leave.read`).
