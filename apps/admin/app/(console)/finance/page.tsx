import { api } from '@greenscape/auth/api';
import { PageHeader } from '@greenscape/ui/layout/dashboard';
import { z } from '@greenscape/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { CashFlowChart } from '@/components/cash-flow-chart';
import { Month, monthName, thisMonth } from '@/lib/finance';
import { peso } from '@/lib/format';
import { can, getStaff } from '@/lib/session';
import { FinanceTabs } from './tabs';

export const metadata: Metadata = { title: 'Finance' };
export const dynamic = 'force-dynamic';

const Summary = z.object({ year: z.number(), includesTest: z.boolean(), months: z.array(Month) });
const p = (c: number) => peso(c / 100);
const ROWS = [
  ['sales', 'Sales (orders, net of refunds)'], ['otherIncome', 'Other income'], ['income', 'Total income'],
  ['payroll', 'Payroll (gross pay)'], ['otherExpenses', 'Other expenses'], ['expenses', 'Total expenses'],
  ['net', 'Net profit'], ['balance', 'Running balance'],
] as const;

export default async function FinancePage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const me = await getStaff();
  if (!me || !can(me, 'finance.read')) redirect('/');
  const current = Number(thisMonth().slice(0, 4));
  const y = Number((await searchParams).year);
  const year = Number.isInteger(y) && y >= 2020 && y <= current + 1 ? y : current;
  const s = await api(`/v1/finance/summary?year=${year}`, Summary);
  const upTo = year === current ? Number(thisMonth().slice(5)) : 12;
  const months = s.months.slice(0, upTo);
  const total = (k: 'income' | 'expenses' | 'net') => months.reduce((n, m) => n + m[k], 0);
  const categories = Object.entries(months.reduce<Record<string, number>>((acc, m) => { for (const [c, v] of Object.entries(m.byCategory)) acc[c] = (acc[c] ?? 0) + v; return acc; }, {})).sort((a, b) => b[1] - a[1]);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Finance" description="Sales and approved payroll are counted automatically. Add everything else as income or expense entries." />
      <FinanceTabs on="summary" />
      <nav aria-label="Year" className="flex items-center gap-3 text-sm">
        <Link href={`/finance?year=${year - 1}`} aria-label={`Show ${year - 1}`}>← {year - 1}</Link>
        <span className="font-semibold">{year}</span>
        {year < current && <Link href={`/finance?year=${year + 1}`} aria-label={`Show ${year + 1}`}>{year + 1} →</Link>}
      </nav>
      {s.includesTest && <p className="tone-orange rounded-xl bg-(--tone-soft) px-4 py-3 text-sm text-(--tone-ink)">Sales include test payments.</p>}
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {([['Income', total('income')], ['Expenses', total('expenses')], ['Net profit', total('net')]] as const).map(([k, v]) => (
          <div key={k} className="flex flex-col gap-1 rounded-2xl border border-rule bg-paper-3 p-4">
            <dt className="text-xs text-muted">{k}, {year === current ? 'year to date' : year}</dt>
            <dd className={`tabular text-xl font-semibold ${k === 'Net profit' && v < 0 ? 'text-danger' : ''}`}>{p(v)}</dd>
          </div>
        ))}
      </dl>
      <section aria-labelledby="cf-h" className="flex flex-col gap-3 rounded-2xl border border-rule bg-paper-3 p-4">
        <h3 id="cf-h" className="font-semibold">Cash flow</h3>
        <CashFlowChart months={s.months} label={`Monthly income and expenses for ${year}, with the running balance`} />
      </section>
      <section aria-labelledby="pl-h" className="flex flex-col gap-3">
        <h3 id="pl-h" className="font-semibold">Monthly profit and loss</h3>
        <div className="overflow-x-auto rounded-2xl border border-rule bg-paper-3">
          <table className="tabular w-full text-sm" data-testid="pnl">
            <thead><tr className="text-left text-xs text-muted"><th className="sticky left-0 bg-paper-3 p-3 font-medium">Month</th>{months.map((m) => <th key={m.month} className="p-3 text-right font-medium"><Link href={`/finance/entries?month=${m.month}`}>{monthName(m.month)}</Link></th>)}</tr></thead>
            <tbody>
              {ROWS.map(([k, label]) => (
                <tr key={k} className={`border-t border-rule ${k === 'income' || k === 'expenses' || k === 'net' ? 'font-semibold' : ''}`}>
                  <th scope="row" className="sticky left-0 bg-paper-3 p-3 text-left font-[inherit] whitespace-nowrap">{label}</th>
                  {months.map((m) => <td key={m.month} className={`p-3 text-right whitespace-nowrap ${(k === 'net' || k === 'balance') && m[k] < 0 ? 'text-danger' : ''}`}>{p(m[k])}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {categories.length > 0 && (
        <section aria-labelledby="cat-h" className="flex flex-col gap-3">
          <h3 id="cat-h" className="font-semibold">Entries by category</h3>
          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {categories.map(([c, v]) => <li key={c} className="flex justify-between gap-3 rounded-xl border border-rule bg-paper-3 px-4 py-2 text-sm"><span>{c}</span><span className="tabular">{p(v)}</span></li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
