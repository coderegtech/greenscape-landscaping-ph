// The developer console's pages besides the system overview. Every route takes the same guard as the overview
// (system.monitor and an authenticator session). Read-only, and no secret value ever leaves the server.
import { statfs } from 'node:fs/promises';
import os from 'node:os';
import { collections, PAGES, pageContent } from '@greenscape/content';
import type { RequestHandler, Router } from 'express';
import type { Deps } from '../../lib/deps.ts';
import { openApiDocument, registry } from '../../lib/openapi.ts';
import { check } from '../health/routes.ts';

type Facts = [label: string, value: string][];

const DAY = 86_400_000;
const LOG_PAGE = 50;
const yesNo = (v: unknown) => (v ? 'Yes' : 'No');
const setOr = (v: unknown) => (v ? 'Set' : 'Not set');
const num = (n: number) => n.toLocaleString('en-PH');
const size = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.round(b / 1e3)} KB`);
const when = (d: Date | null | undefined) => (d ? d.toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila' }) : 'None recorded');

/** A reachability check plus whatever figures the service reports about itself. */
async function service(name: string, read: () => Promise<Facts>) {
  let facts: Facts = [];
  const c = await check(async () => { facts = await read(); }, 4000);
  return { name, ok: c.ok, latencyMs: c.latencyMs, facts };
}

export function sectionRoutes(r: Router, { db, mongo, redis, cache, storage, realtime, env }: Deps, guard: RequestHandler[]) {
  const doc = (path: string, summary: string) => registry.registerPath({ method: 'get', path: `/v1/developer/${path}`, tags: ['developer'], auth: true, summary: `${summary} (system.monitor, authenticator session).`, responses: { 200: { description: 'ok' } } });
  const get = (path: string, summary: string, handler: RequestHandler) => {
    doc(path, summary);
    r.get(`/${path}`, ...guard, handler);
  };

  get('infrastructure', 'Databases, cache, storage, realtime and this API instance', async (_req, res) => {
    const services = await Promise.all([
      service('PostgreSQL', async () => {
        const [row] = await db.$queryRaw<{ version: string; bytes: bigint; connections: bigint }[]>`SELECT current_setting('server_version') AS version, pg_database_size(current_database()) AS bytes, (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database()) AS connections`;
        return [['Version', row!.version], ['Database size', size(Number(row!.bytes))], ['Connections', String(row!.connections)]];
      }),
      service('MongoDB', async () => {
        const s = await mongo.db.stats();
        return [['Collections', num(s.collections)], ['Documents', num(s.objects)], ['Data size', size(s.dataSize)], ['Storage size', size(s.storageSize)]];
      }),
      service('Redis', async () => {
        if (!(await cache.ping())) throw new Error('not connected');
        const info = Object.fromEntries((await redis.info()).split('\r\n').map((l) => l.split(':')));
        return [['Version', info.redis_version], ['Memory used', info.used_memory_human], ['Connected clients', info.connected_clients], ['Keys', num(await redis.dbsize())]];
      }),
      service('Supabase Storage', async () => {
        if (!(await storage.ping())) throw new Error('not reachable');
        return [];
      }),
      service('WebSocket', async () => {
        const s = realtime.status();
        if (!s.attached) throw new Error('not attached');
        return [['Open connections', String(s.connections)]];
      }),
    ]);
    const disk = await statfs('.').catch(() => null);
    const cpu = process.cpuUsage();
    res.json({
      services,
      instance: [
        ['Host', os.hostname()], ['Environment', env.NODE_ENV], ['Version', env.APP_VERSION], ['Node', process.version],
        ['Started', when(new Date(Date.now() - process.uptime() * 1000))], ['CPU cores', String(os.availableParallelism())],
        ['Process CPU time', `${((cpu.user + cpu.system) / 1e6).toFixed(1)} s`], ['Process memory', size(process.memoryUsage().rss)],
        ['Host memory free', `${size(os.freemem())} of ${size(os.totalmem())}`],
        ['Disk free', disk ? `${size(disk.bavail * disk.bsize)} of ${size(disk.blocks * disk.bsize)}` : 'Unavailable'],
      ] satisfies Facts,
    });
  });

  get('integrations', 'Outside services: which are configured, and what the records show for the last 30 days', async (_req, res) => {
    const since = new Date(Date.now() - 30 * DAY);
    const [hooks, hooksFailed, lastHook, deliveries, delivered, devices] = await Promise.all([
      db.webhookEvent.count({ where: { receivedAt: { gte: since } } }),
      db.webhookEvent.count({ where: { error: { not: null }, receivedAt: { gte: since } } }),
      db.webhookEvent.findFirst({ orderBy: { receivedAt: 'desc' }, select: { receivedAt: true } }),
      db.notificationDelivery.groupBy({ by: ['status'], where: { createdAt: { gte: since } }, _count: true }),
      db.notificationDelivery.findFirst({ where: { deliveredAt: { not: null } }, orderBy: { deliveredAt: 'desc' }, select: { deliveredAt: true } }),
      db.pushSubscription.groupBy({ by: ['app'], _count: true }),
    ]);
    res.json({
      integrations: [
        { name: 'Payments', configured: env.PAYMENT_PROVIDER === 'mock' || !!(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET), facts: [
          ['Provider', env.PAYMENT_PROVIDER === 'mock' ? 'Mock (no real money)' : 'Stripe test mode'], ['Live payments approved', yesNo(env.PAYMENTS_LIVE_APPROVED)],
          ['Webhooks received', num(hooks)], ['Webhooks failed', num(hooksFailed)], ['Last webhook', when(lastHook?.receivedAt)],
        ] },
        { name: 'Web Push', configured: !!(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY), facts: [
          ...devices.map((d): [string, string] => [`Subscribed devices (${d.app})`, num(d._count)]),
          ...deliveries.map((d): [string, string] => [`Deliveries ${d.status.toLowerCase()}`, num(d._count)]),
          ['Last delivered', when(delivered?.deliveredAt)],
        ] },
        { name: 'Email (SMTP)', configured: !!env.SMTP_URL, facts: [['Sender', env.MAIL_FROM], ['Delivery', env.SMTP_URL ? 'Sent through the server' : 'Logged, not sent']] },
        { name: 'AI assistant', configured: !!(env.ANTHROPIC_API_KEY || env.OPENAI_COMPAT_API_KEY), facts: [
          ['Anthropic key', setOr(env.ANTHROPIC_API_KEY)], ['OpenAI-compatible key', setOr(env.OPENAI_COMPAT_API_KEY)], ['Model', env.ASSISTANT_MODEL ?? 'Default'],
        ] },
        { name: 'Sentry', configured: !!env.SENTRY_DSN, facts: [['Error reporting', env.SENTRY_DSN ? 'On' : 'Off']] },
      ] satisfies { name: string; configured: boolean; facts: Facts }[],
    });
  });

  get('requests', 'The last 500 API requests from the past 24 hours; filter by minutes, method, status (a code or 4xx/5xx), minMs', async (req, res) => {
    const q = req.query as Record<string, string | undefined>;
    const since = new Date(Date.now() - (Number(q.minutes) || 1440) * 60_000).toISOString();
    const status = /^[1-5](xx|\d\d)$/.test(q.status ?? '') ? q.status!.replace('xx', '') : '';
    const rows = (await redis.lrange(`${env.CACHE_PREFIX}:mon:log`, 0, -1).catch(() => null))
      ?.flatMap((e) => { try { return [JSON.parse(e) as { at: string; method: string; route: string; status: number; ms: number; requestId?: string }]; } catch { return []; } })
      .filter((e) => e.at >= since && (!q.method || e.method === q.method) && String(e.status).startsWith(status) && e.ms >= (Number(q.minMs) || 0));
    const page = Math.max(1, Math.floor(Number(q.page)) || 1);
    res.json({ available: !!rows, total: rows?.length ?? 0, page, pageSize: LOG_PAGE, items: rows?.slice((page - 1) * LOG_PAGE, page * LOG_PAGE) ?? [] });
  });

  // Served here because /v1/openapi.json is off in production unless API_DOCS=true.
  get('openapi', 'The OpenAPI document of this API', (_req, res) => {
    res.json(openApiDocument(env.API_PUBLIC_URL, env.APP_VERSION));
  });

  get('seo', 'Search metadata of the published website content', async (_req, res) => {
    const content = mongo.db;
    const saved = await content.collection(collections.pages).find({ locale: 'en', slug: { $in: PAGES.map((p) => p.key) } }).toArray();
    const found: { path: string; title: string; seo: { title?: string; description?: string; noindex?: boolean } }[] = PAGES.map((def) => {
      const d = saved.find((s) => s.slug === def.key);
      return { path: def.path, title: def.title, seo: pageContent(def, d?.published, d?.seo).seo };
    });
    for (const [collection, base] of [[collections.services, '/services'], [collections.projects, '/projects'], [collections.articles, '/stories']] as const) {
      const docs = await content.collection(collection).find({ locale: 'en', status: 'published' }, { projection: { slug: 1, seo: 1, 'published.title': 1 } }).sort({ slug: 1 }).limit(200).toArray();
      found.push(...docs.map((d) => ({ path: `${base}/${d.slug}`, title: String(d.published?.title ?? d.slug), seo: d.seo ?? {} })));
    }
    res.json({
      pages: found.map(({ path, title, seo }) => {
        const shown = seo.title || title;
        const description = seo.description ?? '';
        const issues = [
          !description && 'No description of its own',
          description.length > 160 && 'Description over 160 characters',
          shown.length > 60 && 'Title over 60 characters',
          seo.noindex && 'Hidden from search engines',
        ].filter((i): i is string => !!i);
        return { path, title: shown, description, issues };
      }),
    });
  });

  get('security', 'Refused requests in the last 7 days and the audit log (action prefix, page)', async (req, res) => {
    const q = req.query as Record<string, string | undefined>;
    const action = String(q.action ?? '').slice(0, 60);
    const page = Math.min(500, Math.max(1, Math.floor(Number(q.page)) || 1));
    const where = action ? { action: { startsWith: action } } : {};
    // Entries carry no ip, userAgent or before/after: the detail stays in the admin console's viewer.
    const [rows, total] = await Promise.all([
      db.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * LOG_PAGE, take: LOG_PAGE, select: { id: true, createdAt: true, action: true, entityType: true, entityId: true, actor: { select: { email: true } } } }),
      db.auditLog.count({ where }),
    ]);
    res.json({ page, pageSize: LOG_PAGE, total, items: rows.map((a) => ({ id: a.id, at: a.createdAt.toISOString(), actor: a.actor?.email ?? null, action: a.action, entityType: a.entityType, entityId: a.entityId })) });
  });

  get('configuration', 'Settings this API runs with; secrets only as set or not set', (_req, res) => {
    // An allowlist, never the whole environment: a new variable stays hidden until someone adds it here.
    const shown = (...keys: (keyof typeof env)[]): Facts => keys.map((k) => [k, String(env[k] ?? 'Not set') || 'Not set']);
    const secrets = ['DATABASE_URL', 'MONGODB_URL', 'REDIS_URL', 'SMTP_URL', 'SUPABASE_SECRET_KEY', 'INTERNAL_API_KEY', 'REVALIDATE_SECRET', 'PREVIEW_SECRET', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'MOCK_PAYMENT_SECRET', 'VAPID_PRIVATE_KEY', 'SENTRY_DSN', 'ANTHROPIC_API_KEY', 'OPENAI_COMPAT_API_KEY'] as const;
    res.json({
      groups: [
        { title: 'Service', facts: shown('NODE_ENV', 'APP_VERSION', 'API_PUBLIC_URL', 'WEB_URL', 'ADMIN_URL', 'EMPLOYEE_URL', 'DEVELOPER_URL', 'CORS_ORIGINS', 'LOG_LEVEL', 'API_DOCS', 'CACHE_PREFIX') },
        { title: 'Security and limits', facts: shown('REQUIRE_STAFF_MFA', 'RATE_LIMIT_PER_MIN', 'FORM_RATE_LIMIT_PER_HOUR') },
        { title: 'Shop and notifications', facts: [
          ...shown('PAYMENT_PROVIDER', 'PAYMENTS_LIVE_APPROVED', 'RESERVATION_MINUTES'),
          ['Quote recipients', String(env.QUOTE_NOTIFY_TO.length)], ['Order recipients', String(env.ORDER_NOTIFY_TO.length)],
        ] satisfies Facts },
        { title: 'Secrets', facts: secrets.map((k): [string, string] => [k, setOr(env[k])]) },
      ],
    });
  });
}
