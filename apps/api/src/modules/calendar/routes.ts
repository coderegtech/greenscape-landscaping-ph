// Calendar: a read-only view over existing records, no event store. Each source appears only with its permission:
// projects (projects.read), approved leave (leave.read), deliveries (orders.read), who is on shift (employees.read).
import { Ymd, z } from '@greenscape/validation';
import { Router } from 'express';
import type { Deps } from '../../lib/deps.ts';
import { AppError } from '../../lib/errors.ts';
import { registry } from '../../lib/openapi.ts';
import { currentAuth, requirePermission } from '../../middleware/auth.ts';
import { manilaDate } from '../attendance/time.ts';
import { daysBetween, loadAssignments, roster } from './roster.ts';

const Query = z.object({ from: Ymd, to: Ymd }).refine((q) => q.from <= q.to, 'from is after to');
const MAX_DAYS = 42; // a six-week month grid
registry.registerPath({ method: 'get', path: '/v1/calendar', tags: ['calendar'], auth: true, summary: `Projects, approved leave, deliveries and shifts between from and to (≤ ${MAX_DAYS} days), each by its own permission (calendar.read)`, query: Query, responses: { 200: { description: 'events and roster' } } });

type Event = { kind: 'project' | 'leave' | 'delivery'; id: string; title: string; start: string; end: string; href: string };
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const day = (s: string) => new Date(`${s}T00:00:00Z`);

export function calendarRoutes({ db }: Deps) {
  const r = Router();
  r.get('/', requirePermission('calendar.read'), async (req, res) => {
    const { from, to } = Query.parse(req.query);
    const days = daysBetween(from, to);
    if (days.length > MAX_DAYS) throw AppError.badRequest(`Ask for at most ${MAX_DAYS} days.`);
    const can = (p: string) => currentAuth(res).permissions.has(p);

    const [projects, leave, deliveries, assignments] = await Promise.all([
      can('projects.read') ? db.project.findMany({ where: { startDate: { not: null, lte: day(to) }, OR: [{ endDate: null }, { endDate: { gte: day(from) } }] }, select: { id: true, name: true, number: true, status: true, startDate: true, endDate: true } }) : [],
      can('leave.read') ? db.leaveRequest.findMany({ where: { status: 'APPROVED', startDate: { lte: day(to) }, endDate: { gte: day(from) } }, include: { employee: { select: { firstName: true, lastName: true } }, leaveType: { select: { name: true } } } }) : [],
      // No scheduled delivery date exists: a delivery shows on the day it went out or was delivered (Manila time).
      can('orders.read') ? db.orderEvent.findMany({ where: { type: { in: ['fulfillment.out_for_delivery', 'fulfillment.delivered'] }, createdAt: { gte: new Date(Date.parse(`${from}T00:00:00+08:00`)), lt: new Date(Date.parse(`${to}T00:00:00+08:00`) + 86_400_000) } }, include: { order: { select: { id: true, number: true } } } }) : [],
      can('employees.read') ? loadAssignments(db, from, to) : null,
    ]);

    const events: Event[] = [
      ...projects.map((p) => ({ kind: 'project' as const, id: p.id, title: `${p.name} (${p.number})`, start: ymd(p.startDate!), end: ymd(p.endDate ?? p.startDate!), href: `/projects/${p.id}` })),
      ...leave.map((l) => ({ kind: 'leave' as const, id: l.id, title: `${l.employee.firstName} ${l.employee.lastName}: ${l.leaveType.name}`, start: ymd(l.startDate), end: ymd(l.endDate), href: '/leave?status=APPROVED' })),
      ...deliveries.map((e) => { const d = manilaDate(e.createdAt); return { kind: 'delivery' as const, id: e.id, title: `${e.type.endsWith('delivered') ? 'Delivered' : 'Out for delivery'}: ${e.order.number}`, start: d, end: d, href: `/orders/${e.order.id}` }; }),
    ].sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title));

    res.set('cache-control', 'no-store').json({ from, to, events, roster: assignments && roster(assignments, days) });
  });
  return r;
}
