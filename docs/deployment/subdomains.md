# Subdomains

| Host | Service | Port (container) |
|---|---|---|
| `greenscapelandscapingph.com` | `apps/web` | 3000 |
| `employee.greenscapelandscapingph.com` | `apps/employee` | 3002 |
| `admin.greenscapelandscapingph.com` | `apps/admin` | 3001 |
| `developer.greenscapelandscapingph.com` | `apps/developer` | 3003 |
| `api.greenscapelandscapingph.com` | `apps/api` | 4000 |

Images: each service has its own Dockerfile, built from the repository root (`docker build -f apps/<service>/Dockerfile .`);
`docker/compose.prod.yml` has all the services, and `docs/deployment/dokploy.md` has the per-service Dokploy settings. Only a TLS-terminating reverse proxy is public;
it routes each host to its service and adds HTTPS (HSTS is sent by the apps in production).

## Environment

Every origin comes from the environment; nothing is hard-coded for production.

| Variable | Set on | Example |
|---|---|---|
| `WEB_URL` | api, web, admin, employee | `https://greenscapelandscapingph.com` |
| `ADMIN_URL` | api, web | `https://admin.greenscapelandscapingph.com` |
| `EMPLOYEE_URL` | api, web | `https://employee.greenscapelandscapingph.com` |
| `DEVELOPER_URL` | api | `https://developer.greenscapelandscapingph.com` |
| `NEXT_PUBLIC_API_URL` | web, admin, employee, developer (build) | `https://api.greenscapelandscapingph.com` |
| `CORS_ORIGINS` | api | the portal and developer console origins, comma-separated |
| `INTERNAL_API_KEY` | api, web, admin, employee, developer | same random value everywhere |

## Supabase

- Site URL: the website. Redirect URLs: `https://<each portal host>/auth/callback**`. Local: `supabase/config.toml`
  lists `localhost:3000`, `3001`, `3002` (restart Supabase after changing it).
- Google provider: website origin only (`docs/auth/google-oauth.md`).

## Cookies and CSRF

Session cookies are host-only (no `Domain`), `SameSite=Lax`, `Secure` over HTTPS: the three portals never share a
session. State-changing calls go to the API with a bearer token (no cookie auth on the API), and Next server actions
check the request origin. Do not set a parent-domain cookie.

## Local development

`pnpm dev` starts all apps on localhost (3000, 3001, 3002, 3003, 4000). No DNS needed.
