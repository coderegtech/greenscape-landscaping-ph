import { api } from '@greenscape/auth/api';
import { EmptyState, PageHeader, StatusPill } from '@greenscape/ui/layout/dashboard';
import { PAYROLL_STATUSES, z } from '@greenscape/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { StartRun } from '@/components/payroll-controls';
import { peso, tabClass } from '@/lib/format';
import { manilaToday } from '@/lib/hr';
import { RUN_TONE, RunRow, c2p, day } from '@/lib/payroll';
import { can, getStaff } from '@/lib/session';

export const metadata: Metadata = { title: 'Payroll' };
export const dynamic = 'force-dynamic';

export default async function PayrollPage() {
  const me = await getStaff();
  if (!me || !can(me, 'payroll.read')) redirect('/');
  const runs = await api('/v1/payroll/runs', z.array(RunRow));
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Payroll" description="Pay is worked out twice a month from attendance, approved leave and daily rates. Each payroll starts as a draft, goes for approval, then is locked." />
      <nav aria-label="Payroll" className="flex flex-wrap gap-1 border-b border-rule">
        <Link href="/payroll" className={tabClass} aria-current="page">Runs</Link>
        <Link href="/payroll/rates" className={tabClass}>Daily rates</Link>
        <Link href="/payroll/deductions" className={tabClass}>Deductions</Link>
      </nav>
      {can(me, 'payroll.manage') && <StartRun today={manilaToday()} />}
      {runs.length ? (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3" data-testid="payroll-runs">
          {runs.map((r) => (
            <li key={r.id} className="relative flex flex-col gap-1.5 rounded-2xl border border-rule bg-paper-3 p-4 hover:bg-paper-2">
              <span className="flex items-center justify-between gap-2">
                <Link href={`/payroll/${r.id}`} className="tabular font-semibold text-ink no-underline after:absolute after:inset-0">{r.number}</Link>
                <StatusPill tone={RUN_TONE[r.status]}>{PAYROLL_STATUSES[r.status]}</StatusPill>
              </span>
              <span className="text-sm text-ink-2">{day(r.periodStart)} to {day(r.periodEnd)}</span>
              <span className="tabular text-sm">{r.employees} payslip{r.employees === 1 ? '' : 's'} · take-home {peso(c2p(r.netCentavos))}</span>
            </li>
          ))}
        </ul>
      ) : <EmptyState variant="employees" title="No payroll yet">{can(me, 'payroll.manage') ? 'Set daily rates first, then start the payroll for a period.' : 'Payroll runs appear here once HR starts one.'}</EmptyState>}
    </div>
  );
}
