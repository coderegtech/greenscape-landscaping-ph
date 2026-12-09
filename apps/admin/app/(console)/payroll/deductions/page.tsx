import { api } from '@greenscape/auth/api';
import { PageHeader } from '@greenscape/ui/layout/dashboard';
import { DEDUCTION_KINDS, DEDUCTION_LABELS, z } from '@greenscape/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { DeductionEditor } from '@/components/payroll-editors';
import { tabClass } from '@/lib/format';
import { manilaToday } from '@/lib/hr';
import { day } from '@/lib/payroll';
import { can, getStaff } from '@/lib/session';

export const metadata: Metadata = { title: 'Deductions' };
export const dynamic = 'force-dynamic';

const Rule = z.object({ kind: z.string(), effectiveFrom: z.string(), config: z.unknown(), updatedAt: z.string() });
const HELP: Record<string, string> = {
  sss: 'A monthly amount, half taken each payday: the employee share of their salary credit, which is their pay rounded and kept between the lowest and highest credit.',
  philhealth: 'A monthly amount, half taken each payday: the premium rate on pay (kept between the lowest and highest amount counted), times the part the employee pays.',
  pagibig: 'A monthly amount, half taken each payday: the employee rate (or the low earner rate) on pay, counting pay up to the most pay counted.',
  tax: 'Worked out per half-month pay after the other deductions. Find the highest row the pay is over: tax is its fixed tax, plus its percent of the pay above that row.',
};

export default async function DeductionsPage() {
  const me = await getStaff();
  if (!me || !can(me, 'payroll.read')) redirect('/');
  const rules = await api('/v1/payroll/deductions', z.array(Rule));
  const today = manilaToday();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Payroll" description="Government contributions and tax taken from each payslip. When SSS, PhilHealth, Pag-IBIG or the BIR publish new tables, enter the new figures with the date they start." />
      <nav aria-label="Payroll" className="flex flex-wrap gap-1 border-b border-rule">
        <Link href="/payroll" className={tabClass}>Runs</Link>
        <Link href="/payroll/rates" className={tabClass}>Daily rates</Link>
        <Link href="/payroll/deductions" className={tabClass} aria-current="page">Deductions</Link>
      </nav>
      <div className="grid gap-4 xl:grid-cols-2">
        {DEDUCTION_KINDS.map((k) => {
          const history = rules.filter((r) => r.kind === k);
          const current = history.find((r) => r.effectiveFrom <= today) ?? history.at(-1);
          return (
            <section key={k} aria-labelledby={`h-${k}`} className="flex min-w-0 flex-col gap-3 rounded-2xl border border-rule bg-paper-3 p-4">
              <h3 id={`h-${k}`} className="font-semibold">{DEDUCTION_LABELS[k]}</h3>
              <p className="text-xs text-muted">{HELP[k]}</p>
              <DeductionEditor kind={k} label={DEDUCTION_LABELS[k]} config={current?.config ?? {}} today={today} since={current && day(current.effectiveFrom)} readOnly={!can(me, 'payroll.manage')} />
              {history.length > 1 && <p className="text-xs text-muted">Also saved for: {history.filter((r) => r !== current).map((r) => day(r.effectiveFrom)).join(', ')}</p>}
            </section>
          );
        })}
      </div>
    </div>
  );
}
