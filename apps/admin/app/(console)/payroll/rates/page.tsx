import { api } from '@greenscape/auth/api';
import { PageHeader } from '@greenscape/ui/layout/dashboard';
import { z } from '@greenscape/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { RateEditor } from '@/components/payroll-editors';
import { peso, tabClass } from '@/lib/format';
import { manilaToday } from '@/lib/hr';
import { c2p, day } from '@/lib/payroll';
import { can, getStaff } from '@/lib/session';

export const metadata: Metadata = { title: 'Daily rates' };
export const dynamic = 'force-dynamic';

const Rate = z.object({ employeeId: z.string(), name: z.string(), position: z.string().nullable(), dailyRateCentavos: z.number().nullable(), effectiveFrom: z.string().nullable(), upcoming: z.object({ dailyRateCentavos: z.number(), effectiveFrom: z.string() }).nullable() });

export default async function RatesPage() {
  const me = await getStaff();
  if (!me || !can(me, 'payroll.read')) redirect('/');
  const rates = await api('/v1/payroll/rates', z.array(Rate));
  const today = manilaToday();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Payroll" description="Each employee's pay per day. A new rate starts on its date; each payroll uses the rate in effect on the last day of its pay period." />
      <nav aria-label="Payroll" className="flex flex-wrap gap-1 border-b border-rule">
        <Link href="/payroll" className={tabClass}>Runs</Link>
        <Link href="/payroll/rates" className={tabClass} aria-current="page">Daily rates</Link>
        <Link href="/payroll/deductions" className={tabClass}>Deductions</Link>
      </nav>
      <ul className="flex flex-col divide-y divide-rule rounded-2xl border border-rule bg-paper-3" data-testid="rates">
        {rates.map((r) => (
          <li key={r.employeeId} className="flex flex-col gap-3 p-4 lg:flex-row lg:items-end lg:justify-between">
            <span className="flex flex-col gap-0.5">
              <span className="font-semibold">{r.name}</span>
              <span className="tabular text-xs text-muted">
                {r.position ? `${r.position} · ` : ''}
                {r.dailyRateCentavos === null ? <span className="text-danger">No rate yet</span> : `${peso(c2p(r.dailyRateCentavos))}/day since ${day(r.effectiveFrom!)}`}
                {r.upcoming && ` · ${peso(c2p(r.upcoming.dailyRateCentavos))} from ${day(r.upcoming.effectiveFrom)}`}
              </span>
            </span>
            {can(me, 'payroll.manage') && <RateEditor employeeId={r.employeeId} name={r.name} rate={r.dailyRateCentavos === null ? '' : (r.dailyRateCentavos / 100).toFixed(2)} today={today} />}
          </li>
        ))}
      </ul>
    </div>
  );
}
