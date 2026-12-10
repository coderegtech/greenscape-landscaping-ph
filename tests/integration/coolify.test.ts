import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app.ts';
import { closeDeps, type Deps } from '../../apps/api/src/lib/deps.ts';
import { collections } from '../../packages/content/src/client.ts';
import { STUB_TOKEN, startCoolifyStub, type Stub } from '../fixtures/coolify-stub.ts';
import { testDeps } from './helpers.ts';
import { deleteAuthUsers, signedInUser } from './supabase.ts';

// Developer → Infrastructure → Coolify monitoring, against a stand-in Coolify API.
const as = (t: string) => ({ Authorization: `Bearer ${t}` });
const tag = `coolify${Date.now()}`;
const BASE = '/v1/admin/coolify';
let stub: Stub;
let deps: Deps;
let app: ReturnType<typeof createApp>;
const authIds: string[] = [];
const t = { admin: '', plainAdmin: '', content: '' };

async function withRoles(label: string, roles: string[]) {
  const u = await signedInUser(`${label}-${tag}`);
  authIds.push(u.authUserId);
  await request(app).get('/v1/auth/me').set(as(u.token)).expect(200);
  const user = await deps.db.user.findUniqueOrThrow({ where: { authUserId: u.authUserId } });
  const rows = await deps.db.role.findMany({ where: { key: { in: roles } } });
  await deps.db.userRole.createMany({ data: rows.map((r) => ({ userId: user.id, roleId: r.id })), skipDuplicates: true });
  await deps.cache.invalidateTags([`authz:user:${user.id}`]);
  return u.token;
}
const clearData = () => Promise.all([collections.coolifyDeployments, collections.coolifySamples].map((c) => deps.mongo.db.collection(c).deleteMany({})));
/** Forget the last poll so the next request talks to the stub again. */
const forget = () => deps.redis.del(`${deps.env.CACHE_PREFIX}:coolify:state`, `${deps.env.CACHE_PREFIX}:coolify:logs-denied`);
const get = (path: string) => request(app).get(`${BASE}${path}`).set(as(t.admin));

beforeAll(async () => {
  stub = await startCoolifyStub();
  deps = await testDeps({ CACHE_PREFIX: `gs:test:${tag}`, MONGODB_DB: 'greenscape_test_coolify', COOLIFY_BASE_URL: stub.url, COOLIFY_API_TOKEN: STUB_TOKEN });
  app = createApp(deps);
  await clearData();
  [t.admin, t.plainAdmin, t.content] = await Promise.all([withRoles('super', ['super_admin']), withRoles('admin', ['admin']), withRoles('cms', ['content_manager'])]);
}, 60_000);

afterAll(async () => {
  await deps.mongo.db.dropDatabase();
  const users = await deps.db.user.findMany({ where: { authUserId: { in: authIds } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  await deps.db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { entityId: { in: ids } }] } });
  await deps.db.user.deleteMany({ where: { id: { in: ids } } });
  await deleteAuthUsers(authIds);
  await closeDeps(deps);
  await stub.close();
});

describe('coolify monitoring', () => {
  it('needs system.monitor on every route', async () => {
    for (const path of ['/overview', '/history', '/deployments', '/deployments/x/logs', '/logs/application/app1']) {
      await request(app).get(`${BASE}${path}`).expect(401);
      await request(app).get(`${BASE}${path}`).set(as(t.content)).expect(403);
      await request(app).get(`${BASE}${path}`).set(as(t.plainAdmin)).expect(403); // technical: super admin only
    }
  });

  it('collects inventory, status and deployments, and sends no secret to the console', async () => {
    await forget();
    const res = await get('/overview').expect(200);
    expect(res.text).not.toContain('SECRET');
    expect(res.text).not.toContain(STUB_TOKEN);
    expect(res.body.connection).toMatchObject({ ok: true, version: '4.0.0-stub', error: null });
    const { servers, applications, resources, deploymentStats, health } = res.body.data;
    expect(servers).toHaveLength(2);
    expect(servers[0]).toMatchObject({ name: 'palawan-1', online: true, availability: 1, resources: { total: 4, running: 3, stopped: 1 } });
    expect(servers[0].metrics).toEqual({ cpuPercent: null, memoryPercent: null, diskPercent: null, networkBytesPerSec: null });
    expect(servers[1]).toMatchObject({ online: false, availability: 0 });
    expect(applications[0]).toMatchObject({ project: 'Greenscape', environment: 'production', server: 'palawan-1', availability: 1, url: 'https://***@shop.example.com' });
    expect(applications[0].lastDeployment).toMatchObject({ status: 'finished', appUuid: 'app1' });
    expect(resources.map((r: { kind: string }) => r.kind)).toEqual(['database', 'service']);
    expect(resources[1].containers).toEqual([{ uuid: 'svcapp1', name: 'web', kind: 'application', status: { state: 'running', health: 'healthy' } }]);
    expect(deploymentStats).toMatchObject({ succeeded: 1, failed: 1, active: 1 });
    expect(health).toBe('degraded');

    const history = (await get('/history').expect(200)).body;
    expect(history.points.at(-1).servers.srv1).toEqual({ online: 1, running: 3, stopped: 1 });
    const page = (await get('/deployments?status=failed').expect(200)).body;
    expect(page).toMatchObject({ total: 1, items: [{ uuid: 'app1-dep2', appUuid: 'app1' }] });
    expect(stub.hits.every((h) => h.method === 'GET')).toBe(true);
  });

  it('serves the cached snapshot between polls; a manual refresh is throttled', async () => {
    const before = stub.hits.length;
    await get('/overview').expect(200);
    await get('/overview?refresh=1').expect(200); // polled under 5 s ago
    expect(stub.hits.length).toBe(before);
  });

  it('masks container and build logs, filters them, and only reads listed resources', async () => {
    const logs = await get('/logs/application/app1').expect(200);
    expect(logs.body).toMatchObject({ available: true, total: 3 });
    expect(logs.text).not.toContain('SECRET');
    expect((await get('/logs/application/app1?q=LISTENING').expect(200)).body.lines).toHaveLength(1);
    expect((await get('/logs/service/svc1?container=svcapp1').expect(200)).body.available).toBe(true);
    expect((await get('/deployments/app1-dep1/logs').expect(200)).text).not.toContain('SECRET');
    await get('/logs/application/unknown').expect(404);
    await get('/logs/application/..%2F..%2Fdeploy').expect(400);
  });

  it('says logs are unavailable when the token may not read them, and stops asking', async () => {
    stub.mode.logsStatus = 403;
    expect((await get('/logs/application/app1').expect(200)).body).toMatchObject({ available: false, reason: expect.stringContaining('read:sensitive') });
    const before = stub.hits.length;
    await get('/logs/database/db1').expect(200);
    expect(stub.hits.length).toBe(before);
    stub.mode.logsStatus = undefined;
  });

  it('keeps the last good data when Coolify fails', async () => {
    const state = `${deps.env.CACHE_PREFIX}:coolify:state`;
    const saved = JSON.parse((await deps.redis.get(state))!);
    await deps.redis.set(state, JSON.stringify({ ...saved, lastAttemptAt: new Date(0).toISOString() }));
    stub.mode.status = 500;
    const res = await get('/overview?refresh=1').expect(200);
    stub.mode.status = undefined;
    expect(res.body.connection).toMatchObject({ ok: false, error: 'Coolify returned a server error.', lastSuccessAt: saved.lastSuccessAt });
    expect(res.body.data.applications).toHaveLength(2);
  });

  it('reports a rejected token and an unreachable instance', async () => {
    for (const [over, message] of [[{ COOLIFY_API_TOKEN: 'wrong-token' }, 'rejected'], [{ COOLIFY_BASE_URL: 'http://127.0.0.1:1' }, 'cannot be reached']] as const) {
      await forget();
      const other = createApp({ ...deps, env: { ...deps.env, ...over } });
      const res = await request(other).get(`${BASE}/overview`).set(as(t.admin)).expect(200);
      expect(res.body.connection.ok).toBe(false);
      expect(res.body.connection.error).toContain(message);
      expect(res.body.data).toBeNull();
    }
  });

  it('says so when Coolify is not configured', async () => {
    const off = createApp({ ...deps, env: { ...deps.env, COOLIFY_API_TOKEN: undefined } });
    const res = await request(off).get(`${BASE}/overview`).set(as(t.admin)).expect(200);
    expect(res.body).toMatchObject({ configured: false, data: null });
  });
});
