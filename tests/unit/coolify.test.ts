import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CoolifyError, allowedPath, createCoolifyClient } from '../../apps/api/src/modules/coolify/client.ts';
import { RawApplication, RawDatabase, deploymentLogLines, list, parseStatus, redact } from '../../apps/api/src/modules/coolify/normalize.ts';
import { navFor } from '../../apps/admin/lib/nav.ts';
import { STUB_TOKEN, startCoolifyStub, type Stub } from '../fixtures/coolify-stub.ts';

let stub: Stub;
beforeAll(async () => { stub = await startCoolifyStub(); });
afterAll(() => stub.close());

const client = (token = STUB_TOKEN) => createCoolifyClient({ baseUrl: stub.url, token });
const failure = async (p: Promise<unknown>) => (await p.then(() => { throw new Error('expected a failure'); }, (e: unknown) => e)) as CoolifyError;

describe('read-only client', () => {
  it('refuses every action and secret path before sending anything', async () => {
    const send = vi.fn();
    const c = createCoolifyClient({ baseUrl: stub.url, token: 't', fetch: send });
    for (const path of ['/deploy', '/enable', '/disable', '/applications/a/start', '/applications/a/restart', '/services/a/stop', '/databases/a/restart', '/servers/a/validate',
      '/servers/a/transfer', '/servers/import/check', '/applications/a/envs', '/security/keys', '/servers/a/registries', '/applications/a/secret-manager', '/applications/a/logs/../start', '/version?x=1']) {
      expect(allowedPath(path), path).toBe(false);
      await expect(c.get(path)).rejects.toThrow('not allowed');
    }
    expect(send).not.toHaveBeenCalled();
  });

  it('only ever sends GET, with the token in the header', async () => {
    const send = vi.fn(async () => new Response('[]'));
    await createCoolifyClient({ baseUrl: 'https://c.example/api/v1/', token: 'tok', fetch: send }).get('/deployments/applications/abc', { skip: 10, take: 10 });
    const [url, init] = send.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://c.example/api/v1/deployments/applications/abc?skip=10&take=10');
    expect(init.method).toBe('GET');
    expect(init.redirect).toBe('error');
    expect(init.headers).toMatchObject({ authorization: 'Bearer tok' });
  });

  it('connects (the version is plain text)', async () => {
    expect(await client().get('/version')).toBe('4.0.0-stub');
    expect(await client().get('/servers')).toHaveLength(2);
  });

  it('reports a bad token, a missing permission and rate limiting without echoing Coolify', async () => {
    expect((await failure(client('wrong').get('/version'))).kind).toBe('auth');
    stub.mode.status = 403;
    const denied = await failure(client().get('/servers'));
    expect(denied.kind).toBe('forbidden');
    expect(denied.message).not.toContain('SECRET');
    stub.mode.status = 500;
    expect((await failure(client().get('/servers'))).kind).toBe('upstream');
    stub.mode.status = undefined;
    const limited = createCoolifyClient({ baseUrl: stub.url, token: 't', fetch: async () => new Response('', { status: 429, headers: { 'retry-after': '90' } }) });
    expect((await failure(limited.get('/servers'))).retryAfterSec).toBe(90);
  });

  it('reports an unreachable instance and a timeout', async () => {
    expect((await failure(createCoolifyClient({ baseUrl: 'http://127.0.0.1:1', token: 't' }).get('/version'))).kind).toBe('unreachable');
    const hang: typeof fetch = (_u, init) => new Promise((_r, reject) => init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason)));
    expect((await failure(createCoolifyClient({ baseUrl: stub.url, token: 't', timeoutMs: 20, fetch: hang }).get('/version'))).kind).toBe('timeout');
  });
});

describe('normalising and masking', () => {
  it('drops every field that is not on the allow-list', async () => {
    const apps = list(RawApplication, await client().get('/applications'));
    const dbs = list(RawDatabase, await client().get('/databases'));
    const json = JSON.stringify([apps.map(({ fqdn, ...a }) => a), dbs]);
    expect(json).not.toContain('SECRET');
    expect(apps[0]).not.toHaveProperty('http_basic_auth_password');
    expect(dbs[0]).not.toHaveProperty('internal_db_url');
  });

  it('skips broken items and rejects a response that is not a list', () => {
    expect(list(RawApplication, [{ name: 'no uuid' }, { uuid: 'a', status: 42 }])).toEqual([{ uuid: 'a', status: null }]);
    expect(() => list(RawApplication, { message: 'nope' })).toThrow(CoolifyError);
  });

  it('reads status strings, leaving unknown health unavailable', () => {
    expect(parseStatus('running:healthy')).toEqual({ state: 'running', health: 'healthy' });
    expect(parseStatus('running (unhealthy)')).toEqual({ state: 'running', health: 'unhealthy' });
    expect(parseStatus('unknown:unknown:excluded')).toEqual({ state: 'unknown', health: null });
    expect(parseStatus(null)).toEqual({ state: 'unknown', health: null });
  });

  it('masks secrets in log text', () => {
    for (const line of [
      'DATABASE_URL=postgres://u:hunter2@db/app', 'connect redis://:hunter2@cache:6379', 'Authorization: Bearer hunter2hunter2', 'POSTGRES_PASSWORD: hunter2',
      '{"api_key":"hunter2"}', 'docker run -e APP_THING=hunter2 img', '--build-arg KEY_X=hunter2', 'client_secret=hunter2&x=1',
      '-----BEGIN OPENSSH PRIVATE KEY-----\nhunter2\n-----END OPENSSH PRIVATE KEY-----',
    ]) expect(redact(line), line).not.toContain('hunter2');
    expect(redact('GET /health 200 in 4ms')).toBe('GET /health 200 in 4ms');
  });

  it('leaves Coolify’s hidden commands out of a deployment log', async () => {
    const d = (await client().get('/deployments/app1-dep1')) as { logs: string };
    const lines = deploymentLogLines(d.logs);
    expect(lines).toHaveLength(2);
    expect(lines.join('\n')).not.toContain('SECRET');
    expect(deploymentLogLines('plain\ntoken=abc')).toEqual(['plain', 'token=***']);
  });
});

describe('navigation', () => {
  it('shows Coolify monitoring only with system.monitor', () => {
    const me = (permissions: string[]) => ({ permissions }) as never;
    const links = (permissions: string[]) => navFor(me(permissions)).flatMap((g) => g.items.map((i) => i.href));
    expect(links(['admin.access', 'system.monitor'])).toContain('/infrastructure/coolify');
    expect(links(['admin.access'])).not.toContain('/infrastructure/coolify');
  });
});
