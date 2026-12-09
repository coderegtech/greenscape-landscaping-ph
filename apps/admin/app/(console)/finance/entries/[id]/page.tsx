import { ApiError, api } from '@greenscape/auth/api';
import { PageHeader, StatusPill } from '@greenscape/ui/layout/dashboard';
import { FINANCE_KINDS, z } from '@greenscape/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { FinanceEntryForm } from '@/components/finance-entry-form';
import { Entry } from '@/lib/finance';
import { peso, when } from '@/lib/format';
import { day } from '@/lib/payroll';
import { can, getStaff } from '@/lib/session';

export const metadata: Metadata = { title: 'Finance entry' };
export const dynamic = 'force-dynamic';

const Detail = Entry.extend({ receipt: z.object({ mimeType: z.string(), url: z.string() }).nullable() });

export default async function EntryPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await getStaff();
  if (!me || !can(me, 'finance.read')) redirect('/');
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const e = await api(`/v1/finance/entries/${id}`, Detail).catch((err) => { if (err instanceof ApiError && err.status === 404) notFound(); throw err; });
  return (
    <div className="flex flex-col gap-6">
      <Link href={`/finance/entries?month=${e.date.slice(0, 7)}`} className="text-sm">← Income and expenses</Link>
      <PageHeader title={e.description} description={`${day(e.date)} · ${e.category} · last changed ${when(e.updatedAt)}`}>
        <StatusPill tone={e.kind === 'EXPENSE' ? 'orange' : 'green'}>{FINANCE_KINDS[e.kind]}</StatusPill>
      </PageHeader>
      <p className="tabular text-2xl font-semibold">{peso(e.amountCentavos / 100)}</p>
      {e.receipt ? (
        <section aria-labelledby="r-h" className="flex flex-col gap-2">
          <h3 id="r-h" className="font-semibold">Receipt</h3>
          {e.receipt.mimeType.startsWith('image/')
            // eslint-disable-next-line @next/next/no-img-element -- short-lived signed link, not optimisable
            ? <a href={e.receipt.url} target="_blank" rel="noreferrer"><img src={e.receipt.url} alt={`Receipt for ${e.description}`} className="max-h-80 w-auto rounded-xl border border-rule" /></a>
            : <a href={e.receipt.url} target="_blank" rel="noreferrer">Open the receipt (PDF)</a>}
          <p className="text-xs text-muted">The link works for 5 minutes; reload the page for a new one.</p>
        </section>
      ) : <p className="text-sm text-muted">No receipt attached.</p>}
      {can(me, 'finance.manage') && (
        <section aria-labelledby="edit-h" className="flex flex-col gap-3 border-t border-rule pt-6">
          <h3 id="edit-h" className="font-semibold">Edit</h3>
          <FinanceEntryForm initial={{ id: e.id, kind: e.kind, date: e.date, category: e.category, description: e.description, amount: (e.amountCentavos / 100).toFixed(2), hasReceipt: !!e.receipt }} />
        </section>
      )}
    </div>
  );
}
