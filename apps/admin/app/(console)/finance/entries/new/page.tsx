import { PageHeader } from '@greenscape/ui/layout/dashboard';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { FinanceEntryForm } from '@/components/finance-entry-form';
import { manilaToday } from '@/lib/hr';
import { can, getStaff } from '@/lib/session';

export const metadata: Metadata = { title: 'New entry' };
export const dynamic = 'force-dynamic';

export default async function NewEntryPage() {
  const me = await getStaff();
  if (!me || !can(me, 'finance.manage')) redirect('/finance/entries');
  return (
    <div className="flex flex-col gap-6">
      <Link href="/finance/entries" className="text-sm">← Income and expenses</Link>
      <PageHeader title="New entry" description="An expense or income that is not an online order or payroll." />
      <FinanceEntryForm initial={{ id: null, kind: 'EXPENSE', date: manilaToday(), category: 'Materials', description: '', amount: '', hasReceipt: false }} />
    </div>
  );
}
