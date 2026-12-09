// Who is scheduled to work on which day, from work-schedule assignments. Shared by the calendar and the workload view.
import type { Prisma } from '@greenscape/database';
import { addDays, weekdayOf } from '../attendance/time.ts';

export interface RosterShift { weekday: number; startTime: string; endTime: string; breakMinutes: number }
export interface RosterAssignment { employeeId: string; name: string; effectiveFrom: string; effectiveTo: string | null; shifts: RosterShift[] }
export interface RosterEntry { employeeId: string; name: string; start: string; end: string; minutes: number }

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
/** Paid minutes of one shift; an end not after the start runs overnight (as in attendance/time.ts). */
export const shiftMinutes = (s: RosterShift) => Math.max(0, ((toMin(s.endTime) - toMin(s.startTime) + 1440) % 1440 || 1440) - s.breakMinutes);

export const daysBetween = (from: string, to: string) => {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
};

/** For each day, the shifts of each employee's latest assignment in effect that day. */
export function roster(assignments: RosterAssignment[], days: string[]) {
  const out: Record<string, RosterEntry[]> = {};
  for (const day of days) {
    const current = new Map<string, RosterAssignment>();
    for (const a of assignments) {
      if (a.effectiveFrom > day || (a.effectiveTo && a.effectiveTo < day)) continue;
      const seen = current.get(a.employeeId);
      if (!seen || seen.effectiveFrom < a.effectiveFrom) current.set(a.employeeId, a);
    }
    const wd = weekdayOf(day);
    out[day] = [...current.values()]
      .flatMap((a) => a.shifts.filter((s) => s.weekday === wd).map((s) => ({ employeeId: a.employeeId, name: a.name, start: s.startTime, end: s.endTime, minutes: shiftMinutes(s) })))
      .sort((x, y) => x.start.localeCompare(y.start) || x.name.localeCompare(y.name));
  }
  return out;
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);
/** Assignments of active employees that overlap [from, to], in the shape `roster` takes. */
export async function loadAssignments(db: Prisma.TransactionClient, from: string, to: string, employeeIds?: string[]): Promise<RosterAssignment[]> {
  const rows = await db.scheduleAssignment.findMany({
    where: {
      effectiveFrom: { lte: new Date(`${to}T00:00:00Z`) },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: new Date(`${from}T00:00:00Z`) } }],
      employee: { employmentStatus: { in: ['ACTIVE', 'PROBATION'] }, ...(employeeIds ? { id: { in: employeeIds } } : {}) },
    },
    include: { employee: { select: { firstName: true, lastName: true } }, schedule: { include: { shifts: true } } },
  });
  return rows.map((a) => ({ employeeId: a.employeeId, name: `${a.employee.firstName} ${a.employee.lastName}`, effectiveFrom: ymd(a.effectiveFrom), effectiveTo: a.effectiveTo && ymd(a.effectiveTo), shifts: a.schedule.shifts }));
}
