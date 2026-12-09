// Approvals inbox: everything waiting for a decision, from each source the caller may decide. Read-only: decisions go
// through each source's own audited route (leave, attendance corrections, quotation sign-off).
import { z } from '@greenscape/validation';
import { Router } from 'express';
import type { Deps } from '../../lib/deps.ts';
import { registry } from '../../lib/openapi.ts';
import { currentAuth, requirePermission } from '../../middleware/auth.ts';

export const ApprovalItem = z.object({
  kind: z.enum(['leave', 'correction', 'quotation', 'payroll']),
  id: z.string(),
  title: z.string(),
  detail: z.string(),
  submittedAt: z.string(),
  href: z.string(),
});
type Item = z.infer<typeof ApprovalItem>;

registry.registerPath({ method: 'get', path: '/v1/approvals', tags: ['approvals'], auth: true, summary: 'Pending leave, attendance corrections, quotation sign-offs and payroll runs the caller may decide, oldest first (approvals.read).', responses: { 200: { description: 'items', schema: z.array(ApprovalItem) } } });

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const LIMIT = 200; // per source; shortcut: no paging, add it if an inbox ever holds more

export function approvalRoutes({ db }: Deps) {
  const r = Router();
  r.get('/', requirePermission('approvals.read'), async (_req, res) => {
    const can = (p: string) => currentAuth(res).permissions.has(p);
    const name = (e: { firstName: string; lastName: string }) => `${e.firstName} ${e.lastName}`;
    const [leave, corrections, quotes, payroll] = await Promise.all([
      can('leave.approve') ? db.leaveRequest.findMany({ where: { status: 'PENDING' }, orderBy: { createdAt: 'asc' }, take: LIMIT, include: { employee: true, leaveType: true } }) : [],
      can('attendance.approve') ? db.attendanceCorrection.findMany({ where: { status: 'PENDING' }, orderBy: { createdAt: 'asc' }, take: LIMIT, include: { record: { include: { employee: true } } } }) : [],
      can('quotations.approve') ? db.quotation.findMany({ where: { status: 'AWAITING_SIGNOFF' }, orderBy: { updatedAt: 'asc' }, take: LIMIT, select: { id: true, number: true, name: true, projectLocation: true, updatedAt: true } }) : [],
      can('payroll.approve') ? db.payrollRun.findMany({ where: { status: 'SUBMITTED' }, orderBy: { submittedAt: 'asc' }, take: LIMIT, include: { _count: { select: { payslips: true } } } }) : [],
    ]);
    const items: Item[] = [
      ...leave.map((l) => ({ kind: 'leave' as const, id: l.id, title: `${name(l.employee)}: ${l.leaveType.name}`, detail: `${ymd(l.startDate)} to ${ymd(l.endDate)}, ${Number(l.days)} day${Number(l.days) === 1 ? '' : 's'}`, submittedAt: l.createdAt.toISOString(), href: '/leave' })),
      ...corrections.map((c) => ({ kind: 'correction' as const, id: c.id, title: `${name(c.record.employee)}: attendance correction`, detail: `${ymd(c.record.workDate)}. ${c.reason}`, submittedAt: c.createdAt.toISOString(), href: '/attendance/corrections' })),
      ...quotes.map((q) => ({ kind: 'quotation' as const, id: q.id, title: `Quotation ${q.number}: ${q.name}`, detail: q.projectLocation ?? 'Awaiting sign-off', submittedAt: q.updatedAt.toISOString(), href: `/quotations/${q.id}` })),
      ...payroll.map((p) => ({ kind: 'payroll' as const, id: p.id, title: `Payroll ${p.number}`, detail: `${ymd(p.periodStart)} to ${ymd(p.periodEnd)}, ${p._count.payslips} payslips`, submittedAt: (p.submittedAt ?? p.updatedAt).toISOString(), href: `/payroll/${p.id}` })),
    ].sort((a, b) => a.submittedAt.localeCompare(b.submittedAt));
    res.set('cache-control', 'no-store').json(items);
  });
  return r;
}
