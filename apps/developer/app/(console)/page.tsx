import { api } from '@greenscape/auth/api';
import { Button } from '@greenscape/ui/components/button';
import { z } from '@greenscape/validation';
import { Activity, CircleAlert, Clock, Gauge, RefreshCw } from 'lucide-react';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { TrafficChart } from '@/components/traffic-chart';
import { getDeveloper } from '@/lib/session';

export const metadata: Metadata = { title: 'System overview' };
export const dynamic = 'force-dynamic';

const Check = z.object({ ok: z.boolean(), latencyMs: z.number(), error: z.string().optional(), detail: z.string().optional() });
const Status = z.object({
  traffic: z.object({
    counted: z.boolean(), minutes: z.number(), total: z.number(), errors: z.number(), avgMs: z.number(), p50: z.number(), p95: z.number(), p99: z.number(),
    series: z.array(z.object({ at: z.string(), n: z.number() })),
    slow: z.array(z.object({ route: z.string(), n: z.number(), avgMs: z.number() })),
  }),
  version: z.string(), environment: z.string(), uptimeSec: z.number(),
  checks: z.record(z.string(), Check),
  requests: z.array(z.object({ date: z.string(), counted: z.boolean(), s5xx: z.number(), s401: z.number(), s403: z.number(), s429: z.number() })),
  recentErrors: z.array(z.object({ at: z.string(), method: z.string(), path: z.string(), status: z.number(), requestId: z.string().optional() })),
  webhooks: z.object({ failed7d: z.number(), stuck: z.number(), recent: z.array(z.object({ id: z.string(), provider: z.string(), type: z.string(), error: z.string().nullable(), receivedAt: z.string() })) }),
  pushJobs: z.object({ failed7d: z.number(), overdue: z.number(), recent: z.array(z.object({ id: z.string(), failureReason: z.string().nullable(), attempts: z.number(), createdAt: z.string() })) }),
});
const LABEL: Record<string, string> = { postgres: 'PostgreSQL', mongo: 'MongoDB', redis: 'Redis', storage: 'Supabase Storage', websocket: 'WebSocket' };
const RANGES = [[15, 'Last 15 minutes'], [60, 'Last hour'], [360, 'Last 6 hours'], [1440, 'Last 24 hours']] as const;
const short = (ymd: string) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-PH', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const when = (iso: string) => new Date(iso).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila' });
const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-PH', { timeStyle: 'short', timeZone: 'Asia/Manila' });
const uptime = (s: number) => (s >= 86_400 ? `${Math.floor(s / 86_400)}d ${Math.floor((s % 86_400) / 3600)}h` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`);

function Card({ title, id, className = '', children }: { title: string; id: string; className?: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className={`min-w-0 rounded-xl border border-rule bg-paper-3 ${className}`}>
      <h3 id={id} className="max-w-none border-b border-rule px-4 py-3 font-sans text-base font-bold">{title}</h3>
      {children}
    </section>
  );
}

const Pill = ({ ok, children }: { ok: boolean; children: React.ReactNode }) => (
  <span className={`rounded-pill px-2.5 py-0.5 text-xs font-semibold ${ok ? 'bg-(--ok-soft) text-(--ok)' : 'bg-(--bad-soft) text-(--bad)'}`}>● {children}</span>
);

export default async function OverviewPage({ searchParams }: { searchParams: Promise<{ minutes?: string }> }) {
  if (!(await getDeveloper())) redirect('/'); // the layout shows the no-access screen
  const minutes = Number((await searchParams).minutes) || 60;
  const s = await api(`/v1/developer/system?minutes=${minutes}`, Status);
  const t = s.traffic;
  const checks = Object.entries(s.checks);
  const down = checks.filter(([, c]) => !c.ok).length;
  const metrics = [
    { label: 'API requests', value: t.total.toLocaleString('en-PH'), note: t.counted ? 'In the chosen range' : 'Not counted: Redis is down', icon: Activity },
    { label: 'P95 response time', value: `${t.p95} ms`, note: `Average ${t.avgMs} ms`, icon: Gauge },
    { label: 'Server error rate', value: `${(t.total ? (t.errors / t.total) * 100 : 0).toFixed(1)}%`, note: `${t.errors} server errors`, icon: CircleAlert },
    { label: 'API uptime', value: uptime(s.uptimeSec), note: `Version ${s.version} (${s.environment})`, icon: Clock },
  ];
  const problems = [
    ...s.recentErrors.map((e) => ({ at: e.at, title: `${e.status} ${e.method} ${e.path}`, note: e.requestId ?? 'Server error' })),
    ...s.webhooks.recent.map((w) => ({ at: w.receivedAt, title: `${w.provider} webhook ${w.type}`, note: w.error ?? 'Failed' })),
    ...s.pushJobs.recent.map((p) => ({ at: p.createdAt, title: 'Push notification failed', note: `${p.failureReason ?? 'unknown'} (${p.attempts} attempts)` })),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="font-sans text-3xl font-bold">System overview</h2>
          <p className="text-sm text-muted">Service health, request traffic, and recent problems.</p>
        </div>
        <form className="flex gap-2" action="/">
          <label className="sr-only" htmlFor="range">Time range</label>
          <select id="range" name="minutes" defaultValue={t.minutes} className="h-10 rounded-lg border border-rule bg-paper-3 px-3 text-sm">
            {RANGES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <Button type="submit" variant="secondary"><RefreshCw aria-hidden /> Refresh</Button>
        </form>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-rule bg-paper-3 px-4 py-3">
        <span aria-hidden className={`size-2.5 rounded-full ${down ? 'bg-(--bad)' : 'bg-(--ok)'}`} />
        <strong>{down ? 'Some services need attention' : 'All services healthy'}</strong>
        <span className="text-sm text-muted">{checks.length - down} healthy · {down} unavailable</span>
        <span className="ml-auto text-sm text-muted">Updated {clock(new Date().toISOString())}</span>
      </div>

      <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map(({ label, value, note, icon: Icon }) => (
          <div key={label} className="flex flex-col gap-1 rounded-xl border border-rule bg-paper-3 p-4">
            <dt className="flex items-center justify-between gap-2 text-sm font-semibold text-muted">{label}<Icon aria-hidden className="size-5 text-(--accent)" /></dt>
            <dd className="tabular text-2xl font-bold">{value}</dd>
            <dd className="text-xs text-muted">{note}</dd>
          </div>
        ))}
      </dl>

      <div className="grid items-start gap-4 lg:grid-cols-[3fr_2fr]">
        <Card title="Request traffic" id="traffic">
          <TrafficChart series={t.series.map((p) => ({ label: clock(p.at), n: p.n }))} />
          <p className="flex flex-wrap gap-x-4 border-t border-rule px-4 py-2.5 text-sm text-muted">
            {([['P50', t.p50], ['P95', t.p95], ['P99', t.p99]] as const).map(([k, v]) => <span key={k}>{k} <strong className="text-ink">{v} ms</strong></span>)}
          </p>
        </Card>
        <Card title="Service health" id="checks">
          <ul className="divide-y divide-rule" data-testid="system-checks">
            {checks.map(([k, c]) => (
              <li key={k} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <span className="mr-auto font-semibold">{LABEL[k] ?? k}</span>
                <span className="tabular text-muted">{c.detail ?? `${c.latencyMs} ms`}</span>
                <Pill ok={c.ok}>{c.ok ? 'Healthy' : 'Unavailable'}</Pill>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Recent problems" id="problems">
          <p className="px-4 pt-3 text-xs text-muted">
            In 7 days: {s.webhooks.failed7d} payment webhooks and {s.pushJobs.failed7d} push jobs failed. Now: {s.webhooks.stuck} webhooks stuck, {s.pushJobs.overdue} push jobs overdue.
          </p>
          {problems.length ? (
            <ul className="divide-y divide-rule">
              {problems.map((p, i) => (
                <li key={i} className="flex flex-col px-4 py-2.5 text-sm">
                  <span className="truncate font-semibold">{p.title}</span>
                  <span className="truncate text-xs text-muted">{when(p.at)} · {p.note}</span>
                </li>
              ))}
            </ul>
          ) : <p className="p-4 text-sm text-muted">None recorded. Full error detail is in the server logs and Sentry.</p>}
        </Card>
        <Card title="Slow endpoints" id="slow">
          {t.slow.length ? (
            <ul className="divide-y divide-rule">
              {t.slow.map((r) => (
                <li key={r.route} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                  <code className="truncate font-mono text-xs">{r.route}</code>
                  <span className="tabular shrink-0 text-muted">{r.avgMs} ms · {r.n}×</span>
                </li>
              ))}
            </ul>
          ) : <p className="p-4 text-sm text-muted">No requests in this range.</p>}
        </Card>
      </div>

      <Card title="Errors and refused requests, last 7 days" id="requests" className="overflow-x-auto">
        {s.requests.some((d) => d.counted) ? (
          <table className="w-full text-sm">
            <thead><tr className="text-left text-muted"><th className="px-4 py-2 font-normal">Day</th><th className="px-4 text-right font-normal">Server errors</th><th className="px-4 text-right font-normal">Not signed in (401)</th><th className="px-4 text-right font-normal">Refused (403)</th><th className="px-4 text-right font-normal">Rate limited (429)</th></tr></thead>
            <tbody>
              {s.requests.map((d) => (
                <tr key={d.date} className="border-t border-rule">
                  <td className="px-4 py-1.5">{short(d.date)}</td>
                  <td className={`tabular px-4 text-right ${d.s5xx ? 'font-bold text-(--bad)' : ''}`}>{d.s5xx}</td>
                  <td className="tabular px-4 text-right">{d.s401}</td>
                  <td className="tabular px-4 text-right">{d.s403}</td>
                  <td className="tabular px-4 text-right">{d.s429}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="p-4 text-sm text-muted">No counts yet (they start when this version runs, and need Redis).</p>}
      </Card>
    </div>
  );
}
