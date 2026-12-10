// A stand-in Coolify API for tests (and for looking at the console without a real instance). Response shapes follow
// Coolify v4's controllers; every secret-bearing field is filled with a SECRET- marker so leaks are visible.
// Run alone with: tsx tests/fixtures/coolify-stub.ts   (http://127.0.0.1:4599, token "stub-token")
import { createServer, type Server } from 'node:http';
import { pathToFileURL } from 'node:url';

export const STUB_TOKEN = 'stub-token';
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

const deployment = (n: number, status: string, app: string) => ({
  deployment_uuid: `${app}-dep${n}`, application_name: app === 'app1' ? 'storefront' : 'worker', server_name: 'palawan-1', status,
  commit: `abc123${n}def4567890`, commit_message: `Change ${n} token=SECRET-commit`, created_at: ago(60 * n), updated_at: ago(60 * n - 3),
  finished_at: status === 'in_progress' ? null : ago(60 * n - 3), restart_only: false, rollback: false,
  configuration_snapshot: { env: 'SECRET-snapshot' },
});
const buildLog = JSON.stringify([
  { output: 'docker login -p SECRET-hidden', hidden: true, timestamp: ago(60) },
  { output: 'Building image with --build-arg DB_PASSWORD=SECRET-arg', hidden: false, timestamp: ago(59) },
  { output: 'Cloning https://x-access-token:SECRET-clone@github.com/acme/site.git', hidden: false, timestamp: ago(58) },
]);

const ROUTES: Record<string, unknown> = {
  '/version': '4.0.0-stub',
  '/servers': [
    { uuid: 'srv1', name: 'palawan-1', ip: '10.0.0.5', settings: { is_reachable: true, is_usable: true, sentinel_token: 'SECRET-sentinel' } },
    { uuid: 'srv2', name: 'backup-1', ip: '10.0.0.6', is_reachable: false, is_usable: false },
  ],
  '/servers/srv1/resources': [
    { uuid: 'app1', status: 'running:healthy', type: 'application' },
    { uuid: 'app2', status: 'exited:unhealthy', type: 'application' },
    { uuid: 'db1', status: 'running:healthy', type: 'standalone-postgresql' },
    { uuid: 'svc1', status: 'running:healthy', type: 'service' },
  ],
  '/servers/srv2/resources': [],
  '/projects': [{ uuid: 'prj1', name: 'Greenscape' }],
  '/projects/prj1/environments': [{ id: 7, name: 'production' }],
  '/applications': [
    { uuid: 'app1', name: 'storefront', status: 'running:healthy', environment_id: 7, fqdn: 'https://admin:SECRET-basic@shop.example.com', git_repository: 'acme/site', git_branch: 'main', build_pack: 'dockerfile', http_basic_auth_password: 'SECRET-http', docker_compose_raw: 'SECRET-compose', manual_webhook_secret_github: 'SECRET-hook' },
    { uuid: 'app2', name: 'worker', status: 'exited:unhealthy', environment_id: 7 },
  ],
  '/databases': [{ uuid: 'db1', name: 'shop-db', status: 'running:healthy', environment_id: 7, database_type: 'standalone-postgresql', internal_db_url: 'postgres://postgres:SECRET-db@db1:5432/app', postgres_password: 'SECRET-pg' }],
  '/services': [{ uuid: 'svc1', name: 'plausible', status: 'running:healthy', environment_id: 7, service_type: 'plausible', docker_compose: 'SECRET-svc', applications: [{ uuid: 'svcapp1', name: 'web', status: 'running (healthy)' }], databases: [] }],
  '/deployments': [deployment(0, 'in_progress', 'app2')],
  '/deployments/applications/app1': { count: 2, deployments: [deployment(1, 'finished', 'app1'), deployment(2, 'failed', 'app1')] },
  '/deployments/applications/app2': { count: 1, deployments: [deployment(0, 'in_progress', 'app2')] },
  '/deployments/app1-dep1': { ...deployment(1, 'finished', 'app1'), logs: buildLog },
  '/applications/app1/logs': { logs: `${ago(2)} listening on :3000\n${ago(1)} DATABASE_URL=postgres://u:SECRET-log@db/app\n${ago(0)} Authorization: Bearer SECRET-bearer-value` },
  '/databases/db1/logs': { logs: `${ago(1)} database system is ready` },
  '/services/svc1/applications/svcapp1/logs': { logs: `${ago(1)} started` },
};

export interface Stub { url: string; hits: { method: string; path: string }[]; mode: { status?: number; logsStatus?: number }; close: () => Promise<void> }

export async function startCoolifyStub(port = 0): Promise<Stub> {
  const hits: Stub['hits'] = [];
  const mode: Stub['mode'] = {};
  const server: Server = createServer((req, res) => {
    const path = new URL(req.url!, 'http://stub').pathname.replace(/^\/api\/v1/, '');
    hits.push({ method: req.method!, path });
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { 'content-type': typeof body === 'string' ? 'text/html' : 'application/json' });
      res.end(typeof body === 'string' ? body : JSON.stringify(body));
    };
    if (req.headers.authorization !== `Bearer ${STUB_TOKEN}`) return send(401, { message: 'Unauthenticated.' });
    if (mode.status) return send(mode.status, { message: 'SECRET-upstream-error' });
    if (path.endsWith('/logs') && mode.logsStatus) return send(mode.logsStatus, { message: 'Missing required permissions: read:sensitive' });
    return path in ROUTES ? send(200, ROUTES[path]) : send(404, { message: 'Not found.' });
  });
  await new Promise<void>((r) => server.listen(port, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${(server.address() as { port: number }).port}`,
    hits, mode,
    close: () => new Promise((r) => { server.closeAllConnections(); server.close(() => r()); }),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) console.log((await startCoolifyStub(4599)).url);
