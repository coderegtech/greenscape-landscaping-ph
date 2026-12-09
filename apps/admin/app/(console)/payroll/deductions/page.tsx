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
  sss: 'Employee share: rate × monthly salary credit (monthly pay rounded to mscStep, kept between mscMin and mscMax).',
  philhealth: 'rate × monthly pay (kept between floor and ceiling) × employeeShare.',
  pagibig: 'lowRate up to lowThreshold monthly pay, else rate, on at most cap.',
  tax: 'Semi-monthly: base + (taxable − over) × rate, using the highest bracket below taxable pay.',
};

export default async function DeductionsPage() {
  const me = await getStaff();
  if (!me || !can(me, 'payroll.read')) redirect('/');
  const rules = await api('/v1/payroll/deductions', z.array(Rule));
  const today = manilaToday();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Payroll" description="Government deductions, as dated rules. Amounts are centavos (₱1 = 100) and monthly unless noted; rates are fractions (0.05 = 5%). Check them against the current SSS, PhilHealth, Pag-IBIG and BIR tables." />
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
              <p className="text-xs text-muted">{HELP[k]}{current ? ` In effect since ${day(current.effectiveFrom)}.` : ' Not set: payroll cannot run.'}</p>
              {can(me, 'payroll.manage')
                ? <DeductionEditor kind={k} label={DEDUCTION_LABELS[k]} config={current?.config ?? {}} today={today} />
                : <pre className="overflow-x-auto rounded-lg bg-paper-2 p-3 text-xs">{JSON.stringify(current?.config, null, 2)}</pre>}
              {history.length > 1 && <p className="text-xs text-muted">Other dates: {history.filter((r) => r !== current).map((r) => day(r.effectiveFrom)).join(', ')}</p>}
            </section>
          );
        })}
      </div>
    </div>
  );
}
