// Coolify monitoring: one poller fills a Redis snapshot that the routes read, so opening the console never fans out to
// Coolify. Deployments and status samples are kept in MongoDB (no schema migration).
import { collections } from '@greenscape/content';
import type {
  CoolifyApplication, CoolifyDeployment, CoolifyHistory, CoolifyLogs, CoolifyOverview, CoolifyResource, CoolifyServer, CoolifySnapshot,
} from '@greenscape/validation';
import type { Deps } from '../../lib/deps.ts';
import { CoolifyError, createCoolifyClient, type CoolifyClient } from './client.ts';
import {
  FINAL, RawApplication, RawDatabase, RawDeployment, RawEnvironment, RawProject, RawServer, RawServerResource, RawService,
  deploymentLogLines, list, parseStatus, redact, toDeployment, withoutCredentials,
} from './normalize.ts';

const SAMPLE_DAYS = 7;
const STATS_DAYS = 30;
const HISTORY_PER_SYNC = 10; // applications whose deployment history is read per poll (Coolify allows 200 requests/min)
const NO_METRICS = { cpuPercent: null, memoryPercent: null, diskPercent: null, networkBytesPerSec: null }; // no such API

interface State {
  data: CoolifySnapshot | null;
  version: string | null;
  error: string | null;
  lastSuccessAt: string | null;
  lastAttemptAt: string | null;
  retryAt: number;
  cursor: number;
}
const EMPTY: State = { data: null, version: null, error: null, lastSuccessAt: null, lastAttemptAt: null, retryAt: 0, cursor: 0 };
interface StoredDeployment extends CoolifyDeployment { _id: string }
interface Sample { at: Date; servers: Record<string, { online: number; running: number; stopped: number }>; apps: Record<string, number> }

const memory = new WeakMap<Deps, State>(); // used while Redis is down
const running = new WeakMap<Deps, Promise<State>>();
const stateKey = (deps: Deps) => `${deps.env.CACHE_PREFIX}:coolify:state`;
const deploymentsIn = (deps: Deps) => deps.mongo.db.collection<StoredDeployment>(collections.coolifyDeployments);
const samplesIn = (deps: Deps) => deps.mongo.db.collection<Sample>(collections.coolifySamples);

export function clientFor({ env }: Pick<Deps, 'env'>): CoolifyClient | null {
  return env.COOLIFY_BASE_URL && env.COOLIFY_API_TOKEN ? createCoolifyClient({ baseUrl: env.COOLIFY_BASE_URL, token: env.COOLIFY_API_TOKEN }) : null;
}

async function readState(deps: Deps): Promise<State> {
  const raw = await deps.redis.get(stateKey(deps)).catch(() => null);
  return raw ? (JSON.parse(raw) as State) : (memory.get(deps) ?? EMPTY);
}

async function writeState(deps: Deps, state: State) {
  memory.set(deps, state);
  await deps.redis.set(stateKey(deps), JSON.stringify(state), 'EX', SAMPLE_DAYS * 86_400).catch(() => undefined);
}

/** A list the token may not read is null (shown as unavailable); every other failure fails the whole poll. */
const optional = <T>(p: Promise<T>): Promise<T | null> =>
  p.catch((err) => { if (err instanceof CoolifyError && (err.kind === 'forbidden' || err.kind === 'not_found')) return null; throw err; });

/** environment id → project and environment names; these change rarely. */
async function environments(deps: Deps, client: CoolifyClient) {
  return deps.cache.getOrSet('coolify:environments', 600, async () => {
    const projects = (await optional(client.get('/projects').then((b) => list(RawProject, b)))) ?? [];
    const out: Record<string, { project: string; environment: string }> = {};
    for (const p of projects) {
      const envs = await optional(client.get(`/projects/${p.uuid}/environments`).then((b) => list(RawEnvironment, b)));
      for (const e of envs ?? []) out[String(e.id)] = { project: p.name ?? p.uuid, environment: e.name ?? String(e.id) };
    }
    return out;
  });
}

async function storeDeployments(deps: Deps, items: CoolifyDeployment[]) {
  if (!items.length) return 0;
  const res = await deploymentsIn(deps).bulkWrite(items.map(({ appUuid, ...d }) => ({
    // The active list does not say which application: keep what a history read already recorded.
    updateOne: { filter: { _id: d.uuid }, update: appUuid ? { $set: { ...d, appUuid } } : { $set: d, $setOnInsert: { appUuid: null } }, upsert: true },
  })));
  return res.upsertedCount;
}

/** Reads one application's history page by page until it meets deployments already stored. */
async function syncAppDeployments(deps: Deps, client: CoolifyClient, appUuid: string) {
  const take = (await deploymentsIn(deps).countDocuments({ appUuid }, { limit: 1 })) ? 10 : 50;
  for (let page = 0; page < 3; page++) {
    const body = (await client.get(`/deployments/applications/${appUuid}`, { skip: page * take, take })) as { count?: number; deployments?: unknown };
    const items = list(RawDeployment, body?.deployments).map((d) => toDeployment(d, appUuid));
    const added = await storeDeployments(deps, items);
    if (added < take || (page + 1) * take >= (body.count ?? 0)) break;
  }
}

async function availability(deps: Deps) {
  const samples = await samplesIn(deps).find({ at: { $gte: new Date(Date.now() - 86_400_000) } }).toArray();
  const ratio = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);
  return {
    server: (uuid: string) => ratio(samples.flatMap((s) => (uuid in s.servers ? [s.servers[uuid]!.online] : []))),
    app: (uuid: string) => ratio(samples.flatMap((s) => (uuid in s.apps ? [s.apps[uuid]!] : []))),
  };
}

const isUp = (state: string) => state === 'running';
const isDown = (state: string) => state === 'exited' || state === 'stopped';

async function collect(deps: Deps, client: CoolifyClient, previous: State) {
  const version = String(await client.get('/version')).slice(0, 40); // first: proves address and token
  const read = <T>(path: string, parse: (b: unknown) => T) => optional(client.get(path).then(parse));
  const [rawServers, rawApps, rawDbs, rawServices, active, envs] = await Promise.all([
    read('/servers', (b) => list(RawServer, b)),
    read('/applications', (b) => list(RawApplication, b)),
    read('/databases', (b) => list(RawDatabase, b)),
    read('/services', (b) => list(RawService, b)),
    read('/deployments', (b) => list(RawDeployment, b)),
    environments(deps, client),
  ]);

  const onServer: Record<string, string> = {}; // resource uuid → server name
  const serverResources = await Promise.all((rawServers ?? []).map(async (s) => {
    const items = await read(`/servers/${s.uuid}/resources`, (b) => list(RawServerResource, b));
    for (const r of items ?? []) onServer[r.uuid] = s.name ?? s.uuid;
    return items;
  }));

  await storeDeployments(deps, (active ?? []).map((d) => toDeployment(d, rawApps?.find((a) => a.name === d.application_name)?.uuid ?? null)));
  // Applications with something unfinished first, then the rest in turn.
  const apps = rawApps ?? [];
  const unfinished = (await deploymentsIn(deps).distinct('appUuid', { status: { $nin: FINAL } })).filter((u): u is string => apps.some((a) => a.uuid === u));
  const turn = apps.slice(0, HISTORY_PER_SYNC).map((_, i) => apps[(previous.cursor + i) % apps.length]!.uuid);
  const history = [...new Set([...unfinished, ...turn])].slice(0, HISTORY_PER_SYNC);
  for (const uuid of history) await optional(syncAppDeployments(deps, client, uuid));
  const cursor = apps.length ? (previous.cursor + turn.length) % apps.length : 0;

  const now = new Date();
  const sample: Sample = { at: now, servers: {}, apps: {} };
  (rawServers ?? []).forEach((s, i) => {
    const states = (serverResources[i] ?? []).map((r) => parseStatus(r.status).state);
    const online = s.settings?.is_reachable ?? s.is_reachable;
    if (online != null) sample.servers[s.uuid] = { online: online ? 1 : 0, running: states.filter(isUp).length, stopped: states.filter(isDown).length };
  });
  for (const a of apps) sample.apps[a.uuid] = isUp(parseStatus(a.status).state) ? 1 : 0;
  await samplesIn(deps).insertOne(sample);
  await samplesIn(deps).deleteMany({ at: { $lt: new Date(now.getTime() - SAMPLE_DAYS * 86_400_000) } });

  const uptime = await availability(deps);
  const last = await deploymentsIn(deps).aggregate<{ _id: string; doc: StoredDeployment }>([
    { $match: { appUuid: { $in: apps.map((a) => a.uuid) } } }, { $sort: { createdAt: -1 } }, { $group: { _id: '$appUuid', doc: { $first: '$$ROOT' } } },
  ]).toArray();
  const lastByApp = new Map(last.map(({ _id, doc: { _id: _, ...d } }) => [_id, d]));
  const counts = await deploymentsIn(deps).aggregate<{ _id: string; n: number }>([
    { $match: { createdAt: { $gte: new Date(now.getTime() - STATS_DAYS * 86_400_000).toISOString() } } }, { $group: { _id: '$status', n: { $sum: 1 } } },
  ]).toArray();
  const count = (status: string) => counts.find((c) => c._id === status)?.n ?? 0;
  const where = (environmentId: string | number | null | undefined) => envs[String(environmentId)] ?? { project: null, environment: null };

  const servers: CoolifyServer[] | null = rawServers?.map((s, i) => {
    const items = serverResources[i];
    const states = items?.map((r) => parseStatus(r.status).state);
    return {
      uuid: s.uuid, name: s.name ?? s.uuid, ip: s.ip ?? null,
      online: s.settings?.is_reachable ?? s.is_reachable ?? null,
      usable: s.settings?.is_usable ?? s.is_usable ?? null,
      resources: states ? { total: states.length, running: states.filter(isUp).length, stopped: states.filter(isDown).length } : null,
      availability: uptime.server(s.uuid),
      metrics: NO_METRICS,
    };
  }) ?? null;

  const applications: CoolifyApplication[] | null = rawApps?.map((a) => ({
    uuid: a.uuid, name: a.name ?? a.uuid, ...where(a.environment_id), server: onServer[a.uuid] ?? null, status: parseStatus(a.status),
    url: withoutCredentials(a.fqdn?.split(',')[0]), repository: withoutCredentials(a.git_repository), branch: a.git_branch ?? null,
    commit: a.git_commit_sha ?? null, buildPack: a.build_pack ?? null,
    lastDeployment: lastByApp.get(a.uuid) ?? null, availability: uptime.app(a.uuid),
  })) ?? null;

  const resources: CoolifyResource[] | null = rawDbs || rawServices ? [
    ...(rawDbs ?? []).map((d): CoolifyResource => ({
      uuid: d.uuid, name: d.name ?? d.uuid, kind: 'database', type: d.database_type ?? d.image ?? null, ...where(d.environment_id),
      server: onServer[d.uuid] ?? null, status: parseStatus(d.status), containers: [],
    })),
    ...(rawServices ?? []).map((s): CoolifyResource => ({
      uuid: s.uuid, name: s.name ?? s.uuid, kind: 'service', type: s.service_type ?? null, ...where(s.environment_id),
      server: onServer[s.uuid] ?? null, status: parseStatus(s.status),
      containers: (['application', 'database'] as const).flatMap((kind) =>
        (s[`${kind}s`] ?? []).map((c) => ({ uuid: c.uuid, name: c.human_name || c.name || c.uuid, kind, status: parseStatus(c.status) }))),
    })),
  ] : null;

  const offline = servers?.filter((s) => s.online === false) ?? [];
  const all = [...(applications ?? []), ...(resources ?? [])];
  const unhealthy = all.filter((r) => r.status.health === 'unhealthy' && !isDown(r.status.state) || ['degraded', 'restarting'].includes(r.status.state));
  const stopped = all.filter((r) => isDown(r.status.state));
  const issues = [
    ...offline.map((s) => `Server ${s.name} is unreachable`),
    ...unhealthy.map((r) => `${r.name} is unhealthy`),
    ...stopped.map((r) => `${r.name} is stopped`),
  ].slice(0, 20);

  const data: CoolifySnapshot = {
    servers, applications, resources,
    deploymentStats: { days: STATS_DAYS, succeeded: count('finished'), failed: count('failed'), cancelled: count('cancelled-by-user'), active: active?.length ?? 0 },
    health: !servers && !applications ? 'unknown' : servers?.length && offline.length === servers.length ? 'down' : issues.length ? 'degraded' : 'healthy',
    issues,
  };
  return { data, version, cursor };
}

/**
 * Polls Coolify unless that happened less than `minAgeMs` ago (or Coolify told us to back off). One caller at a time,
 * across instances. A failed poll keeps the last good data.
 */
export function sync(deps: Deps, client: CoolifyClient, minAgeMs: number): Promise<State> {
  const busy = running.get(deps);
  if (busy) return busy;
  const run = (async () => {
    const previous = await readState(deps);
    const now = Date.now();
    if (now < previous.retryAt || (previous.lastAttemptAt && now - Date.parse(previous.lastAttemptAt) < minAgeMs)) return previous;
    const lock = `${deps.env.CACHE_PREFIX}:lock:coolify-sync`;
    const got = await deps.redis.set(lock, '1', 'PX', 60_000, 'NX').catch(() => 'OK'); // Redis down: single instance assumed
    if (!got) return previous;
    const lastAttemptAt = new Date(now).toISOString();
    let next: State;
    try {
      next = { ...(await collect(deps, client, previous)), error: null, retryAt: 0, lastAttemptAt, lastSuccessAt: lastAttemptAt };
    } catch (err) {
      const e = err instanceof CoolifyError ? err : null;
      deps.log.warn({ err: (err as Error).message }, 'coolify sync failed');
      // Coolify blocks a token that keeps failing, so a refused one is retried slowly.
      const waitSec = e?.kind === 'auth' || e?.kind === 'forbidden' ? 300 : (e?.retryAfterSec ?? 0);
      next = { ...previous, error: e?.message ?? 'Monitoring data could not be collected.', retryAt: waitSec ? now + waitSec * 1000 : 0, lastAttemptAt };
    } finally {
      await deps.redis.del(lock).catch(() => undefined);
    }
    await writeState(deps, next);
    return next;
  })().finally(() => running.delete(deps));
  running.set(deps, run);
  return run;
}

/** The console's view. `refresh` is the manual button (at most every 5 s); otherwise the poller's snapshot is served. */
export async function overview(deps: Deps, refresh: boolean): Promise<CoolifyOverview> {
  const { env } = deps;
  const client = clientFor(deps);
  const pollIntervalSec = env.COOLIFY_POLL_INTERVAL_SECONDS;
  if (!client) return { configured: false, pollIntervalSec, connection: { ok: false, instance: null, version: null, error: null, lastSuccessAt: null, lastAttemptAt: null }, data: null };
  let state = await readState(deps);
  const stale = !state.lastAttemptAt || Date.now() - Date.parse(state.lastAttemptAt) > pollIntervalSec * 2000;
  if (refresh || stale) state = await sync(deps, client, 5000);
  return {
    configured: true,
    pollIntervalSec,
    connection: {
      ok: !state.error && state.lastSuccessAt !== null,
      instance: new URL(env.COOLIFY_BASE_URL!).host,
      version: state.version, error: state.error, lastSuccessAt: state.lastSuccessAt, lastAttemptAt: state.lastAttemptAt,
    },
    data: state.data,
  };
}

export async function deploymentPage(deps: Deps, q: { page: number; status?: string; application?: string }) {
  const pageSize = 25;
  const filter = { ...(q.status ? { status: q.status } : {}), ...(q.application ? { appUuid: q.application } : {}) };
  const [rows, total] = await Promise.all([
    deploymentsIn(deps).find(filter).sort({ createdAt: -1 }).skip((q.page - 1) * pageSize).limit(pageSize).toArray(),
    deploymentsIn(deps).countDocuments(filter),
  ]);
  return { page: q.page, pageSize, total, items: rows.map(({ _id, ...d }) => d) };
}

export async function serverHistory(deps: Deps, hours: number): Promise<CoolifyHistory> {
  const size = (hours * 3_600_000) / 48;
  const samples = await samplesIn(deps).find({ at: { $gte: new Date(Date.now() - hours * 3_600_000) } }).sort({ at: 1 }).toArray();
  const buckets = new Map<number, Sample[]>();
  for (const s of samples) {
    const k = Math.floor(s.at.getTime() / size) * size;
    buckets.set(k, [...(buckets.get(k) ?? []), s]);
  }
  return {
    hours,
    points: [...buckets].map(([at, group]) => ({
      at: new Date(at).toISOString(),
      servers: Object.fromEntries([...new Set(group.flatMap((s) => Object.keys(s.servers)))].map((uuid) => {
        const seen = group.flatMap((s) => (s.servers[uuid] ? [s.servers[uuid]] : []));
        const latest = seen.at(-1)!;
        return [uuid, { online: seen.reduce((n, v) => n + v.online, 0) / seen.length, running: latest.running, stopped: latest.stopped }];
      })),
    })),
  };
}

const unavailable = (reason: string): CoolifyLogs => ({ available: false, reason, total: 0, lines: [] });
const LOGS_DENIED = 'The API token may not read logs. Reading them needs the read:sensitive permission in Coolify.';

/** Logs are read live and never stored. A refusal is remembered so we do not keep asking. */
async function readLogs(deps: Deps, load: (client: CoolifyClient) => Promise<string[] | null>, q: string | undefined): Promise<CoolifyLogs> {
  const client = clientFor(deps);
  if (!client) return unavailable('Coolify is not configured.');
  const denied = `${deps.env.CACHE_PREFIX}:coolify:logs-denied`;
  if (await deps.redis.get(denied).catch(() => null)) return unavailable(LOGS_DENIED);
  try {
    const lines = await load(client);
    if (!lines) return unavailable(LOGS_DENIED);
    const needle = q?.toLowerCase();
    const matched = needle ? lines.filter((l) => l.toLowerCase().includes(needle)) : lines;
    return { available: true, reason: null, total: lines.length, lines: matched.slice(-2000) };
  } catch (err) {
    if (!(err instanceof CoolifyError)) throw err;
    if (err.kind !== 'forbidden') return unavailable(err.message);
    await deps.redis.set(denied, '1', 'EX', 600).catch(() => undefined);
    return unavailable(LOGS_DENIED);
  }
}

export function containerLogs(deps: Deps, path: string, lines: number, q?: string) {
  return readLogs(deps, async (client) => {
    const body = (await client.get(path, { lines, show_timestamps: true })) as { logs?: unknown };
    if (typeof body?.logs !== 'string') throw new CoolifyError('bad_response');
    return redact(body.logs).split('\n').filter(Boolean);
  }, q);
}

export function deploymentLogs(deps: Deps, uuid: string) {
  return readLogs(deps, async (client) => {
    const body = (await client.get(`/deployments/${uuid}`)) as { logs?: unknown };
    // Coolify leaves `logs` out entirely for tokens that may not read them.
    return typeof body?.logs === 'string' ? deploymentLogLines(body.logs).slice(-2000) : null;
  }, undefined);
}

/** The container-log path for a resource in the last snapshot; null for anything we have not listed ourselves. */
export async function logPath(deps: Deps, kind: 'application' | 'database' | 'service', uuid: string, container?: string) {
  const { data } = await readState(deps);
  if (kind === 'application') return data?.applications?.some((a) => a.uuid === uuid) ? `/applications/${uuid}/logs` : null;
  const resource = data?.resources?.find((r) => r.kind === kind && r.uuid === uuid);
  if (!resource) return null;
  if (!container) return `/${kind}s/${uuid}/logs`;
  const child = resource.containers.find((c) => c.uuid === container);
  return child ? `/services/${uuid}/${child.kind}s/${child.uuid}/logs` : null;
}

export function startCoolifyJobs(deps: Deps) {
  const client = clientFor(deps);
  if (!client) return { stop: () => undefined };
  const everyMs = deps.env.COOLIFY_POLL_INTERVAL_SECONDS * 1000;
  const run = () => void sync(deps, client, everyMs - 1000).catch((err) => deps.log.error({ err }, 'coolify job failed'));
  const timer = setInterval(run, everyMs);
  timer.unref();
  run();
  return { stop: () => clearInterval(timer) };
}
