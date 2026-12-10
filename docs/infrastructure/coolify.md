# Coolify monitoring

Admin console → **Developer · Infrastructure → Coolify monitoring** (`/infrastructure/coolify`).
Needs the `system.monitor` permission, which only the super administrator holds (`pnpm db:seed` applies role changes). It is read-only: the console and the
API cannot deploy, restart, stop, roll back or change anything in Coolify.

## Setup

1. In Coolify, enable the API: **Settings → Advanced → API access**. If you use "Allowed IPs", add the API server's.
2. In the team to be monitored, create a **new token used for nothing else** under **Keys & Tokens → API tokens**:
   - `read` is enough for inventory, status and deployment history.
   - Add `read:sensitive` only if you want container and build logs. Such a token can also read passwords and
     environment values in Coolify; the monitor never requests or forwards them, but the token itself is that powerful.
     It generally needs to belong to a team owner or admin.
   - Never give it `write`, `delete`, `deploy` or `root`.
3. Set these on the **API server only** (never with a `NEXT_PUBLIC_` name), then restart it:

| Variable | Meaning |
| --- | --- |
| `COOLIFY_BASE_URL` | e.g. `https://coolify.example.com` (`/api/v1` is added). Use HTTPS unless it is a private network. |
| `COOLIFY_API_TOKEN` | The token. |
| `COOLIFY_POLL_INTERVAL_SECONDS` | Default `30`, 10–3600. |

With either of the first two unset, nothing is polled and the page says Coolify is not connected.
For the Dokploy/compose deployment, add the three variables to the `api` service's environment.

## How it works

`apps/api/src/modules/coolify/`:

- `client.ts` sends GET only, to a fixed list of paths. Anything else throws before a request is made. This matters
  because Coolify has routes that act on GET and routes that return secrets.
- `normalize.ts` keeps only named fields from each response and masks credentials in log and commit text.
- `service.ts` polls on the interval (one API instance at a time, Redis lock), keeps the latest snapshot in Redis, and
  stores deployments (`coolifyDeployments`) and one status sample per poll (`coolifySamples`, kept 7 days) in MongoDB.
- `routes.ts` serves `/v1/admin/coolify/{overview,history,deployments,deployments/:uuid/logs,logs/:kind/:uuid}`.

No Postgres migration. `pnpm content:indexes` adds the MongoDB indexes.

A refused token is retried after 5 minutes and a rate limit after Coolify's `Retry-After`; meanwhile the last good data
stays on screen with the time of the last successful sync.

## What Coolify does not provide

- **CPU, memory, disk and network** figures, for servers or containers: no API. Shown as "Not available".
- Charts therefore cover only what this app observes itself: server reachability and running/stopped resource counts.
- "Availability" is the share of successful polls in the last 24 hours that found the resource running or reachable.
- Deployment history is built from each application's history, ten applications per poll, so it fills in over the first
  few minutes. Statistics cover what has been collected. Database and service deployments are not listed by Coolify.

## Limits

- Log masking is pattern-based. A secret printed in an unusual form can get through, so treat logs as sensitive.
- Developed against Coolify v4's API source and the stand-in server in `tests/fixtures/coolify-stub.ts`. Not yet run
  against a real instance.
