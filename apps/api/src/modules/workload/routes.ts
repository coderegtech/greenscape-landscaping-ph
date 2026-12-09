// Workload: for one Monday-to-Sunday week, each active employee's scheduled hours (minus approved leave) and the
// projects they are crew on, flagged when over or under capacity. Read-only (employees.read; projects with projects.read).
import { Ymd, z } from '@greenscape/validation';
import { Router } from 'express';
import type { Deps } from '../../lib/deps.ts';
import { registry } from '../../lib/openapi.ts';
import { currentAuth, requirePermission } from '../../middleware/auth.ts';
import { addDays, manilaDate, weekdayOf } from '../attendance/time.ts';
import { daysBetween, loadAssignments, roster } from '../calendar/roster.ts';
import { MAX_PROJECTS, MAX_WEEKLY_MINUTES, workload } from './compute.ts';

const Query = z.object({ week: Ymd.optional() });
registry.registerPath({ method: 'get', path: '/v1/workload', tags: ['workload'], auth: true, summary: 'Scheduled hours and project assignments per employee for the week containing `week` (employees.read)', query: Query, responses: { 200: { description: 'week' } } });

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const D = (s: string) => new Date(`${s}T00:00:00Z`);

export function workloadRoutes({ db }: Deps) {
  const r = Router();
  r.get('/', requirePermission('employees.read'), async (req, res) => {
    const day = Query.parse(req.query).week ?? manilaDate(new Date());
    const from = addDays(day, -((weekdayOf(day) + 6) % 7)); // Monday
    const to = addDays(from, 6);
    const days = daysBetween(from, to);
    const [employees, assignments, leave, projects] = await Promise.all([
      db.employee.findMany({ where: { employmentStatus: { in: ['ACTIVE', 'PROBATION'] } }, orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }], select: { id: true, firstName: true, lastName: true, position: true } }),
      loadAssignments(db, from, to),
      db.leaveRequest.findMany({ where: { status: 'APPROVED', startDate: { lte: D(to) }, endDate: { gte: D(from) } }, select: { employeeId: true, startDate: true, endDate: true, halfDay: true } }),
      // Projects running this week; an undated or not-yet-finished project counts while it is active.
      currentAuth(res).permissions.has('projects.read')
        ? db.project.findMany({
          where: { status: { in: ['PLANNED', 'ACTIVE'] }, OR: [{ status: 'ACTIVE', startDate: null }, { startDate: { lte: D(to) }, OR: [{ endDate: null }, { endDate: { gte: D(from) } }] }] },
          select: { id: true, number: true, name: true, status: true, crew: { select: { employeeId: true } } },
        })
        : [],
    ]);
    const people = workload(
      employees.map((e) => ({ employeeId: e.id, name: `${e.firstName} ${e.lastName}`, position: e.position })),
      days,
      roster(assignments, days),
      leave.map((l) => ({ employeeId: l.employeeId, start: ymd(l.startDate), end: ymd(l.endDate), halfDay: l.halfDay })),
      projects.map((p) => ({ id: p.id, number: p.number, name: p.name, status: p.status, crew: p.crew.map((c) => c.employeeId) })),
    );
    res.set('cache-control', 'no-store').json({ from, to, maxHours: MAX_WEEKLY_MINUTES / 60, maxProjects: MAX_PROJECTS, people });
  });
  return r;
}
