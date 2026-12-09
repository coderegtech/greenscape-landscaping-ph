import { api } from '@greenscape/auth/api';
import { EmptyState, PageHeader, StatusPill } from '@greenscape/ui/layout/dashboard';
import { FINANCE_KINDS, z } from '@greenscape/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Entry, monthName, thisMonth } from '@/lib/finance';
import { peso } from '@/lib/format';
import { day } from '@/lib/payroll';
import { can, getStaff } from '@/lib/session';
import { FinanceTabs } from '../tabs';

export const metadata: Metadata = { title: 'Income and expenses' };
export const dynamic = 'force-dynamic';

const shift = (ym: string, by: number) => { const d = new Date(`${ym}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + by); return d.toISOString().slice(0, 7); };

export default async function EntriesPage({ searchParams }: { searchParams: Promise<{ month?: string; kind?: string }> }) {
  const me = await getStaff();
  if (!me || !can(me, 'finance.read')) redirect('/');
  const sp = await searchParams;
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month ?? '') ? sp.month! : thisMonth();
  const kind = sp.kind === 'INCOME' || sp.kind === 'EXPENSE' ? sp.kind : undefined;
  const rows = await api(`/v1/finance/entries?month=${month}${kind ? `&kind=${kind}` : ''}`, z.array(Entry));
  const sum = (k: 'INCOME' | 'EXPENSE') => rows.filter((r) => r.kind === k).reduce((n, r) => n + r.amountCentavos, 0);
  const href = (m: string, k = kind) => `/finance/entries?month=${m}${k ? `&kind=${k}` : ''}`;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Finance" description="Manual income and expenses. Sales and payroll are not entered here; they are counted from their own records.">
        {can(me, 'finance.manage') && <Link href="/finance/entries/new" className="press inline-flex h-10 items-center rounded-pill bg-signal px-4 text-sm font-semibold text-signal-ink no-underline">Add entry</Link>}
      </PageHeader>
      <FinanceTabs on="entries" />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Month" className="flex items-center gap-3 text-sm">
          <Link href={href(shift(month, -1))} aria-label="Previous month">←</Link>
          <span className="font-semibold">{monthName(month, 'long')}</span>
          {month < thisMonth() && <Link href={href(shift(month, 1))} aria-label="Next month">→</Link>}
        </nav>
        <nav aria-label="Type" className="flex gap-1 text-sm">
          {([undefined, 'INCOME', 'EXPENSE'] as const).map((k) => (
            <Link key={k ?? 'all'} href={href(month, k)} aria-current={kind === k ? 'page' : undefined} className="rounded-pill border border-rule px-3 py-1 no-underline aria-[current=page]:border-signal aria-[current=page]:font-semibold">{k ? FINANCE_KINDS[k] : 'All'}</Link>
          ))}
        </nav>
      </div>
      {rows.length > 0 && <p className="tabular text-sm text-ink-2">{kind !== 'EXPENSE' && <>Income {peso(sum('INCOME') / 100)}</>}{!kind && ' · '}{kind !== 'INCOME' && <>Expenses {peso(sum('EXPENSE') / 100)}</>}</p>}
      {rows.length ? (
        <ul className="flex flex-col divide-y divide-rule rounded-2xl border border-rule bg-paper-3" data-testid="finance-entries">
          {rows.map((r) => (
            <li key={r.id} className="relative flex items-center justify-between gap-3 p-4 hover:bg-paper-2">
              <span className="flex min-w-0 flex-col gap-0.5">
                <Link href={`/finance/entries/${r.id}`} className="truncate font-semibold text-ink no-underline after:absolute after:inset-0">{r.description}</Link>
                <span className="text-xs text-muted">{day(r.date)} · {r.category}{r.hasReceipt ? ' · receipt' : ''}</span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-1">
                <span className={`tabular font-semibold ${r.kind === 'EXPENSE' ? '' : 'text-(--tone-ink) tone-green'}`}>{r.kind === 'EXPENSE' ? '−' : '+'}{peso(r.amountCentavos / 100)}</span>
                <StatusPill tone={r.kind === 'EXPENSE' ? 'orange' : 'green'}>{FINANCE_KINDS[r.kind]}</StatusPill>
              </span>
            </li>
          ))}
        </ul>
      ) : <EmptyState variant="orders" title="Nothing entered this month">{can(me, 'finance.manage') ? 'Add expenses like fuel, materials or rent, and income that did not come through online orders.' : 'Entries appear here once someone adds them.'}</EmptyState>}
    </div>
  );
}
