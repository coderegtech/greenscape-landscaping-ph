import { api } from '@greenscape/auth/api';
import { z } from '@greenscape/validation';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Button } from '@greenscape/ui/components/button';
import { Card, FIELD, Header, Pager, when } from '@/components/ui';
import { getDeveloper } from '@/lib/session';

export const metadata: Metadata = { title: 'API activity log' };
export const dynamic = 'force-dynamic';

const Data = z.object({
  available: z.boolean(), total: z.number(), page: z.number(), pageSize: z.number(),
  items: z.array(z.object({ at: z.string(), method: z.string(), route: z.string(), status: z.number(), ms: z.number(), requestId: z.string().optional() })),
});
type Query = { minutes?: string; method?: string; status?: string; minMs?: string; page?: string };

export default async function RequestsPage({ searchParams }: { searchParams: Promise<Query> }) {
  if (!(await getDeveloper())) redirect('/'); // the layout shows the no-access screen
  const q = await searchParams;
  const d = await api(`/v1/developer/requests?${new URLSearchParams(q as Record<string, string>)}`, Data);
  return (
    <div className="flex flex-col gap-4">
      <Header title="API activity log" lead="The last 500 requests of the past 24 hours: route patterns only, never ids, bodies or who asked." />
      <form action="/requests" className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm">Time range
          <select name="minutes" defaultValue={q.minutes ?? '1440'} className={FIELD}><option value="15">Last 15 minutes</option><option value="60">Last hour</option><option value="360">Last 6 hours</option><option value="1440">Last 24 hours</option></select>
        </label>
        <label className="flex flex-col gap-1 text-sm">Method
          <select name="method" defaultValue={q.method ?? ''} className={FIELD}><option value="">All</option>{['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'].map((m) => <option key={m}>{m}</option>)}</select>
        </label>
        <label className="flex flex-col gap-1 text-sm">Status
          <select name="status" defaultValue={q.status ?? ''} className={FIELD}><option value="">All</option>{['2xx', '3xx', '4xx', '5xx'].map((s) => <option key={s}>{s}</option>)}</select>
        </label>
        <label className="flex flex-col gap-1 text-sm">Slower than (ms)
          <input name="minMs" type="number" min={0} defaultValue={q.minMs} className={`${FIELD} w-36`} />
        </label>
        <Button type="submit" variant="secondary">Apply</Button>
      </form>
      <Card title="Requests" id="log" className="overflow-x-auto">
        {!d.available ? <p className="p-4 text-sm text-muted">The log needs Redis, which is not reachable.</p> : d.items.length ? (
          <table className="w-full text-sm" data-testid="request-log">
            <thead><tr className="text-left text-muted"><th className="px-4 py-2 font-normal">Time</th><th className="px-4 font-normal">Method</th><th className="px-4 font-normal">Route</th><th className="px-4 text-right font-normal">Status</th><th className="px-4 text-right font-normal">Duration</th><th className="px-4 font-normal">Request id</th></tr></thead>
            <tbody>
              {d.items.map((r, i) => (
                <tr key={i} className="border-t border-rule">
                  <td className="px-4 py-1.5 whitespace-nowrap">{when(r.at)}</td>
                  <td className="px-4 font-semibold">{r.method}</td>
                  <td className="px-4 font-mono text-xs">{r.route}</td>
                  <td className={`tabular px-4 text-right ${r.status >= 400 ? 'font-bold text-(--bad)' : ''}`}>{r.status}</td>
                  <td className="tabular px-4 text-right whitespace-nowrap">{r.ms} ms</td>
                  <td className="px-4 font-mono text-xs text-muted">{r.requestId ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="p-4 text-sm text-muted">No requests match these filters.</p>}
        <Pager path="/requests" query={q} page={d.page} pageSize={d.pageSize} total={d.total} />
      </Card>
    </div>
  );
}
