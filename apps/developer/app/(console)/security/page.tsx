import { api } from '@greenscape/auth/api';
import { z } from '@greenscape/validation';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Button } from '@greenscape/ui/components/button';
import { Card, Facts, FIELD, Header, Pager, when } from '@/components/ui';
import { getDeveloper } from '@/lib/session';

export const metadata: Metadata = { title: 'Security & audit' };
export const dynamic = 'force-dynamic';

const Signals = z.object({ requests: z.array(z.object({ counted: z.boolean(), s401: z.number(), s403: z.number(), s429: z.number() })) });
const Audit = z.object({
  page: z.number(), pageSize: z.number(), total: z.number(),
  items: z.array(z.object({ id: z.string(), at: z.string(), actor: z.string().nullable(), action: z.string(), entityType: z.string(), entityId: z.string() })),
});

export default async function SecurityPage({ searchParams }: { searchParams: Promise<{ action?: string; page?: string }> }) {
  if (!(await getDeveloper())) redirect('/'); // the layout shows the no-access screen
  const q = await searchParams;
  const [{ requests }, d] = await Promise.all([api('/v1/developer/system', Signals), api(`/v1/developer/security?${new URLSearchParams(q)}`, Audit)]);
  const sum = (k: 's401' | 's403' | 's429') => (requests.some((day) => day.counted) ? requests.reduce((a, day) => a + day[k], 0).toLocaleString('en-PH') : 'Not counted');
  return (
    <div className="flex flex-col gap-4">
      <Header title="Security & audit" lead="Refused requests in the last 7 days and the audit log. Full detail of an entry is in the admin console." />
      <Card title="Refused requests, 7 days" id="signals" className="max-w-xl">
        <Facts rows={[['Not signed in (401)', sum('s401')], ['Refused (403)', sum('s403')], ['Rate limited (429)', sum('s429')]]} />
      </Card>
      <form action="/security" className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-sm">Action starts with
          <input name="action" defaultValue={q.action} maxLength={60} placeholder="user." className={FIELD} />
        </label>
        <Button type="submit" variant="secondary">Filter</Button>
      </form>
      <Card title="Audit log" id="audit" className="overflow-x-auto">
        {d.items.length ? (
          <table className="w-full text-sm" data-testid="audit-log">
            <thead><tr className="text-left text-muted"><th className="px-4 py-2 font-normal">Time</th><th className="px-4 font-normal">Who</th><th className="px-4 font-normal">Action</th><th className="px-4 font-normal">Record</th></tr></thead>
            <tbody>
              {d.items.map((a) => (
                <tr key={a.id} className="border-t border-rule">
                  <td className="px-4 py-1.5 whitespace-nowrap">{when(a.at)}</td>
                  <td className="px-4">{a.actor ?? 'System'}</td>
                  <td className="px-4 font-mono text-xs">{a.action}</td>
                  <td className="px-4 text-muted">{a.entityType} <code className="font-mono text-xs">{a.entityId}</code></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="p-4 text-sm text-muted">No entries match.</p>}
        <Pager path="/security" query={q} page={d.page} pageSize={d.pageSize} total={d.total} />
      </Card>
    </div>
  );
}
