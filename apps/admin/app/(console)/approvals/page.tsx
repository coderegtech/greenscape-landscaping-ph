import { api } from '@greenscape/auth/api';
import { EmptyState, PageHeader, StatusPill } from '@greenscape/ui/layout/dashboard';
import { z } from '@greenscape/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { DecisionButtons } from '@/components/decision-buttons';
import { when } from '@/lib/format';
import { can, getStaff } from '@/lib/session';

export const metadata: Metadata = { title: 'Approvals' };
export const dynamic = 'force-dynamic';

// Mirrors ApprovalItem in apps/api/src/modules/approvals/routes.ts.
const Item = z.object({ kind: z.enum(['leave', 'correction', 'quotation', 'payroll']), id: z.string(), title: z.string(), detail: z.string(), submittedAt: z.string(), href: z.string() });
const KIND = { leave: { label: 'Leave', tone: 'orange' }, correction: { label: 'Attendance', tone: 'blue' }, quotation: { label: 'Quotation', tone: 'purple' }, payroll: { label: 'Payroll', tone: 'green' } } as const;

export default async function ApprovalsPage() {
  const me = await getStaff();
  if (!me || !can(me, 'approvals.read')) redirect('/');
  const items = await api('/v1/approvals', z.array(Item));
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Approvals" description="Everything waiting for your decision, oldest first. Decline asks for a short reason." />
      {items.length ? (
        <ul className="flex flex-col divide-y divide-rule rounded-2xl border border-rule bg-paper-3" data-testid="approvals">
          {items.map((i) => (
            <li key={`${i.kind}:${i.id}`} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="flex items-center gap-2">
                  <StatusPill tone={KIND[i.kind].tone}>{KIND[i.kind].label}</StatusPill>
                  <span className="tabular text-xs text-muted">{when(i.submittedAt)}</span>
                </span>
                <Link href={i.href} className="truncate font-semibold text-ink">{i.title}</Link>
                <span className="line-clamp-2 text-sm text-ink-2">{i.detail}</span>
              </div>
              <DecisionButtons kind={i.kind} id={i.id} />
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState variant="notifications" title="All caught up">No leave, attendance corrections, quotations or payroll are waiting for you.</EmptyState>
      )}
    </div>
  );
}
