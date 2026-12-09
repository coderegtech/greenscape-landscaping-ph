import { ApiError, api } from '@greenscape/auth/api';
import { PageHeader, StatusPill } from '@greenscape/ui/layout/dashboard';
import { PAYROLL_STATUSES, z } from '@greenscape/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { DecisionButtons } from '@/components/decision-buttons';
import { RunSteps } from '@/components/payroll-controls';
import { peso, when } from '@/lib/format';
import { RUN_TONE, c2p, day } from '@/lib/payroll';
import { can, getStaff } from '@/lib/session';

export const metadata: Metadata = { title: 'Payroll run' };
export const dynamic = 'force-dynamic';

// Mirrors GET /v1/payroll/runs/:id. Money in centavos.
const Run = z.object({
  id: z.string(), number: z.string(), periodStart: z.string(), periodEnd: z.string(), status: z.enum(['DRAFT', 'SUBMITTED', 'APPROVED', 'LOCKED']),
  computedAt: z.string().nullable(), submittedBy: z.string().nullable(), decidedBy: z.string().nullable(), decisionNote: z.string().nullable(), mine: z.boolean(),
  payslips: z.array(z.object({
    employeeId: z.string(), employeeName: z.string(), dailyRateCentavos: z.number(), workedMinutes: z.number(), paidLeaveDays: z.number(),
    grossCentavos: z.number(), sssCentavos: z.number(), philhealthCentavos: z.number(), pagibigCentavos: z.number(), taxCentavos: z.number(), netCentavos: z.number(),
  })),
  missingRates: z.array(z.object({ id: z.string(), name: z.string() })),
});
const COLS = [['grossCentavos', 'Gross pay'], ['sssCentavos', 'SSS'], ['philhealthCentavos', 'PhilHealth'], ['pagibigCentavos', 'Pag-IBIG'], ['taxCentavos', 'Tax'], ['netCentavos', 'Take-home']] as const;

export default async function PayrollRunPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await getStaff();
  if (!me || !can(me, 'payroll.read')) redirect('/');
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const run = await api(`/v1/payroll/runs/${id}`, Run).catch((e) => { if (e instanceof ApiError && e.status === 404) notFound(); throw e; });
  const manage = can(me, 'payroll.manage');
  const steps = manage ? ({ DRAFT: ['compute', 'submit'], APPROVED: ['lock'] } as const)[run.status as 'DRAFT' | 'APPROVED'] ?? [] : [];
  const issued = run.status === 'APPROVED' || run.status === 'LOCKED';
  const total = (k: (typeof COLS)[number][0]) => run.payslips.reduce((n, s) => n + s[k], 0);

  return (
    <div className="flex flex-col gap-6">
      <Link href="/payroll" className="text-sm">← All payroll</Link>
      <PageHeader title={`Payroll ${run.number}`} description={`${day(run.periodStart)} to ${day(run.periodEnd)}${run.computedAt ? ` · last worked out ${when(run.computedAt)}` : ''}`}>
        <StatusPill tone={RUN_TONE[run.status]}>{PAYROLL_STATUSES[run.status]}</StatusPill>
      </PageHeader>
      {run.decisionNote && run.status === 'DRAFT' && <p role="status" className="tone-orange rounded-xl bg-(--tone-soft) px-4 py-3 text-sm text-(--tone-ink)">Declined by {run.decidedBy ?? 'an approver'}: {run.decisionNote}</p>}
      {run.status === 'SUBMITTED' && (
        <div className="flex flex-col gap-2 rounded-2xl border border-rule p-4" data-testid="payroll-approval">
          <p className="text-sm text-ink-2">Submitted by {run.submittedBy ?? 'staff'}. {run.mine ? 'Another approver has to decide it.' : 'Approving issues the payslips; declining returns it to draft.'}</p>
          {can(me, 'payroll.approve') && !run.mine && <DecisionButtons kind="payroll" id={run.id} />}
        </div>
      )}
      {steps.length > 0 && <RunSteps id={run.id} steps={[...steps]} />}
      {run.missingRates.length > 0 && run.status === 'DRAFT' && (
        <p className="tone-orange rounded-xl bg-(--tone-soft) px-4 py-3 text-sm text-(--tone-ink)">
          No daily rate for {run.missingRates.map((e) => e.name).join(', ')}. They are left out. <Link href="/payroll/rates">Set rates</Link>, then recalculate.
        </p>
      )}
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {[['Payslips', String(run.payslips.length)], ['Gross pay', peso(c2p(total('grossCentavos')))], ['Take-home', peso(c2p(total('netCentavos')))]].map(([k, v]) => (
          <div key={k} className="flex flex-col gap-1 rounded-2xl border border-rule bg-paper-3 p-3"><dt className="text-xs text-muted">{k}</dt><dd className="tabular text-sm font-semibold">{v}</dd></div>
        ))}
      </dl>
      <ul className="flex flex-col divide-y divide-rule rounded-2xl border border-rule bg-paper-3" data-testid="payslips">
        {run.payslips.map((s) => (
          <li key={s.employeeId} className="flex flex-col gap-2 p-4">
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">{s.employeeName}</span>
              {issued && <a href={`/payroll/${run.id}/payslips/${s.employeeId}`} className="text-sm">Payslip PDF</a>}
            </span>
            <span className="tabular text-xs text-muted">{peso(c2p(s.dailyRateCentavos))}/day · {(s.workedMinutes / 60).toFixed(1)} hours worked{s.paidLeaveDays ? ` · ${s.paidLeaveDays} day${s.paidLeaveDays === 1 ? '' : 's'} paid leave` : ''}</span>
            <dl className="tabular grid grid-cols-3 gap-x-4 gap-y-1 text-sm sm:grid-cols-6">
              {COLS.map(([k, label]) => <div key={k} className="flex flex-col"><dt className="text-xs text-muted">{label}</dt><dd className={k === 'netCentavos' ? 'font-semibold' : ''}>{peso(c2p(s[k]))}</dd></div>)}
            </dl>
          </li>
        ))}
        {run.payslips.length === 0 && <li className="p-4 text-sm text-muted">No payslips: nobody with a daily rate worked or took paid leave in this period.</li>}
      </ul>
    </div>
  );
}
