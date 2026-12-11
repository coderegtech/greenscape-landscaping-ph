// Operational monitoring for the developer console (system.monitor: the developer and super admin roles).
// Daily request counters and the recent-error list live in Redis (short-lived, no personal data); everything else is
// read from records the system already keeps. Full error detail stays in the log stream and Sentry.
import { Router, type RequestHandler } from 'express';
import type { Deps } from '../../lib/deps.ts';
import { AppError } from '../../lib/errors.ts';
import { registry } from '../../lib/openapi.ts';
import { currentAuth, requirePermission } from '../../middleware/auth.ts';
import { addDays, manilaDate } from '../attendance/time.ts';
import { check, websocketCheck } from '../health/routes.ts';
import { sectionRoutes } from './sections.ts';

registry.registerPath({ method: 'get', path: '/v1/developer/system', tags: ['developer'], auth: true, summary: 'Needs an authenticator-app session. Traffic and latency for the last ?minutes=15|60|360|1440, health, storage, daily 5xx/401/403/429 counts, recent server errors, webhook and push-job failures (system.monitor).', responses: { 200: { description: 'status' } } });

const COUNTED = new Set([401, 403, 429]);
const KEEP_DAYS = 8;
const RECENT = 20;
const LOG_KEEP = 500;
const BUCKET_MS = 5 * 60_000;
const RANGES = [15, 60, 360, 1440];
/** Latency histogram upper bounds (ms). shortcut: percentiles are interpolated inside a bound; use an APM if exact ones matter. */
const BOUNDS = [10, 25, 50, 100, 150, 250, 500, 1000, 2500, 5000, 10_000];

export function percentile(hist: number[], p: number) {
  const total = hist.reduce((a, b) => a + b, 0);
  let seen = 0;
  for (let i = 0; i < hist.length; i++) {
    const n = hist[i]!;
    if (n && seen + n >= total * p) {
      const low = BOUNDS[i - 1] ?? 0;
      const high = BOUNDS[i] ?? low;
      return Math.round(low + (high - low) * ((total * p - seen) / n));
    }
    seen += n;
  }
  return 0;
}

/** Request totals, latency and slowest routes over the last `minutes`, summed from the 5-minute Redis buckets. */
async function traffic(redis: Deps['redis'], prefix: string, minutes: number) {
  const now = Math.floor(Date.now() / BUCKET_MS);
  const buckets = Array.from({ length: minutes / 5 }, (_, i) => now - (minutes / 5 - 1) + i);
  const pipe = redis.pipeline();
  for (const b of buckets) pipe.hgetall(`${prefix}:mon:t:${b}`);
  const replies = await pipe.exec().catch(() => null);
  const hist = Array<number>(BOUNDS.length + 1).fill(0);
  const routes = new Map<string, { n: number; ms: number }>();
  let total = 0, errors = 0, ms = 0;
  const series = buckets.map((b, i) => {
    const h = (replies?.[i]?.[1] ?? {}) as Record<string, string>;
    for (const [field, value] of Object.entries(h)) {
      const v = Number(value);
      if (field === 'n') total += v;
      else if (field === 'e') errors += v;
      else if (field === 'ms') ms += v;
      else if (field.startsWith('h:')) hist[Number(field.slice(2))]! += v;
      else {
        const name = field.slice(field.indexOf(':') + 1);
        const r = routes.get(name) ?? { n: 0, ms: 0 };
        if (field.startsWith('rn:')) r.n += v;
        else r.ms += v;
        routes.set(name, r);
      }
    }
    return { at: new Date(b * BUCKET_MS).toISOString(), n: Number(h.n ?? 0) };
  });
  const slow = [...routes].map(([route, r]) => ({ route, n: r.n, avgMs: Math.round(r.ms / (r.n || 1)) })).sort((a, b) => b.avgMs - a.avgMs).slice(0, 5);
  return { counted: replies !== null, minutes, total, errors, avgMs: total ? Math.round(ms / total) : 0, p50: percentile(hist, 0.5), p95: percentile(hist, 0.95), p99: percentile(hist, 0.99), series, slow };
}

/** Counts every request (volume, latency, route), refusals and server errors per Manila day, and keeps the last few server errors (method, path, request id). */
export function requestCounters({ redis, env }: Pick<Deps, 'redis' | 'env'>): RequestHandler {
  return (req, res, next) => {
    const t = performance.now();
    res.on('finish', () => {
      const s = res.statusCode;
      if (req.originalUrl.startsWith('/v1/health')) return; // probes would drown real traffic
      const ms = Math.round(performance.now() - t);
      const bucket = `${env.CACHE_PREFIX}:mon:t:${Math.floor(Date.now() / BUCKET_MS)}`;
      const slot = BOUNDS.findIndex((b) => ms <= b);
      const m = redis.multi().hincrby(bucket, 'n', 1).hincrby(bucket, 'ms', ms).hincrby(bucket, `h:${slot < 0 ? BOUNDS.length : slot}`, 1).expire(bucket, 25 * 3600);
      // The route pattern, never the raw path: ids and emails stay out of Redis and the field count stays bounded.
      if (req.route && s < 400) {
        const route = `${req.method} ${`${req.baseUrl}${String(req.route.path)}`.replace(/(?<=.)\/$/, '')}`;
        m.hincrby(bucket, `rn:${route}`, 1).hincrby(bucket, `rms:${route}`, ms);
      }
      if (s >= 500) m.hincrby(bucket, 'e', 1);
      // The activity log, with the same rule: route pattern only, no paths, ids, query strings, bodies or users.
      const log = `${env.CACHE_PREFIX}:mon:log`;
      const pattern = req.route ? `${req.baseUrl}${String(req.route.path)}`.replace(/(?<=.)\/$/, '') : '(no route)';
      m.lpush(log, JSON.stringify({ at: new Date().toISOString(), method: req.method, route: pattern, status: s, ms, requestId: res.locals.requestId })).ltrim(log, 0, LOG_KEEP - 1).expire(log, 86_400);
      if (s >= 500 || COUNTED.has(s)) {
        const key = `${env.CACHE_PREFIX}:mon:${manilaDate(new Date())}`;
        m.hincrby(key, s >= 500 ? '5xx' : String(s), 1).expire(key, KEEP_DAYS * 86_400);
      }
      if (s >= 500) {
        const entry = JSON.stringify({ at: new Date().toISOString(), method: req.method, path: req.originalUrl.split('?')[0]!.slice(0, 120), status: s, requestId: res.locals.requestId });
        m.lpush(`${env.CACHE_PREFIX}:mon:errors`, entry).ltrim(`${env.CACHE_PREFIX}:mon:errors`, 0, RECENT - 1);
      }
      void m.exec().catch(() => undefined); // Redis down: the log stream and Sentry still have it
    });
    next();
  };
}

// The console always needs the authenticator step, even where REQUIRE_STAFF_MFA is off for the other portals.
const authenticatorSession: RequestHandler = (_req, res, next) => {
  if (currentAuth(res).aal !== 'aal2') throw new AppError(403, 'MFA_REQUIRED', 'Confirm your sign-in with your authenticator app to open the developer console.');
  next();
};

export function developerRoutes(deps: Deps) {
  const { db, mongo, redis, cache, storage, realtime, env } = deps;
  const r = Router();
  const guard = [requirePermission('system.monitor'), authenticatorSession];
  const started = Date.now();

  r.get('/system', ...guard, async (req, res) => {
    const minutes = RANGES.includes(Number(req.query.minutes)) ? Number(req.query.minutes) : 60;
    const today = manilaDate(new Date());
    const week = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
    const since = new Date(Date.now() - 7 * 86_400_000);
    const [stats, postgres, mongoCheck, redisCheck, storageCheck, websocket, counts, errors, webhookFailed, webhookStuck, webhookRecent, pushFailed, pushStuck, pushRecent] = await Promise.all([
      traffic(redis, env.CACHE_PREFIX, minutes),
      check(() => db.$queryRaw`SELECT 1`),
      check(() => mongo.db.command({ ping: 1 })),
      check(async () => { if (!(await cache.ping())) throw new Error('not connected'); }),
      check(async () => { if (!(await storage.ping())) throw new Error('not reachable'); }, 4000),
      websocketCheck(realtime),
      Promise.all(week.map((d) => redis.hgetall(`${env.CACHE_PREFIX}:mon:${d}`).catch(() => null))),
      redis.lrange(`${env.CACHE_PREFIX}:mon:errors`, 0, RECENT - 1).catch(() => [] as string[]),
      db.webhookEvent.count({ where: { error: { not: null }, receivedAt: { gte: since } } }),
      db.webhookEvent.count({ where: { processedAt: null, error: null, receivedAt: { lt: new Date(Date.now() - 10 * 60_000) } } }),
      db.webhookEvent.findMany({ where: { error: { not: null } }, orderBy: { receivedAt: 'desc' }, take: 5, select: { id: true, provider: true, type: true, error: true, receivedAt: true } }),
      db.notificationDelivery.count({ where: { status: 'FAILED', createdAt: { gte: since } } }),
      db.notificationDelivery.count({ where: { status: 'PENDING', nextAttemptAt: { lt: new Date(Date.now() - 15 * 60_000) } } }),
      db.notificationDelivery.findMany({ where: { status: 'FAILED' }, orderBy: { createdAt: 'desc' }, take: 5, select: { id: true, failureReason: true, attempts: true, createdAt: true } }),
    ]);
    res.json({
      traffic: stats,
      version: env.APP_VERSION,
      environment: env.NODE_ENV,
      uptimeSec: Math.round((Date.now() - started) / 1000),
      checks: { postgres, mongo: mongoCheck, redis: redisCheck, storage: storageCheck, websocket },
      requests: week.map((date, i) => ({ date, counted: counts[i] !== null, s5xx: Number(counts[i]?.['5xx'] ?? 0), s401: Number(counts[i]?.['401'] ?? 0), s403: Number(counts[i]?.['403'] ?? 0), s429: Number(counts[i]?.['429'] ?? 0) })),
      recentErrors: errors.map((e) => { try { return JSON.parse(e) as object; } catch { return null; } }).filter(Boolean),
      webhooks: { failed7d: webhookFailed, stuck: webhookStuck, recent: webhookRecent.map((w) => ({ ...w, error: w.error?.slice(0, 200) ?? null, receivedAt: w.receivedAt.toISOString() })) },
      pushJobs: { failed7d: pushFailed, overdue: pushStuck, recent: pushRecent.map((p) => ({ ...p, failureReason: p.failureReason?.slice(0, 200) ?? null, createdAt: p.createdAt.toISOString() })) },
    });
  });

  sectionRoutes(r, deps, guard);
  return r;
}
