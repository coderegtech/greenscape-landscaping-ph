// Per-employee load for one week: scheduled hours (shifts minus approved leave) and the projects they are crew on.
import type { RosterEntry } from '../calendar/roster.ts';

/** PH Labor Code normal hours: 8 a day, 6 days a week. */
export const MAX_WEEKLY_MINUTES = 48 * 60;
/** shortcut: a fixed limit on concurrent projects; make it a setting if crews routinely run more. */
export const MAX_PROJECTS = 2;

export type Flag = 'over' | 'under' | 'unavailable' | null;
export interface Person { employeeId: string; name: string; position: string | null }
export interface Leave { employeeId: string; start: string; end: string; halfDay: boolean }
export interface WeekProject { id: string; number: string; name: string; status: string; crew: string[] }

export function workload(people: Person[], days: string[], rosterByDay: Record<string, RosterEntry[]>, leave: Leave[], projects: WeekProject[]) {
  return people.map((p) => {
    let minutes = 0;
    let leaveDays = 0;
    for (const d of days) {
      const scheduled = (rosterByDay[d] ?? []).filter((s) => s.employeeId === p.employeeId).reduce((n, s) => n + s.minutes, 0);
      const off = leave.find((l) => l.employeeId === p.employeeId && l.start <= d && l.end >= d);
      if (off && scheduled) leaveDays += off.halfDay ? 0.5 : 1;
      minutes += off ? (off.halfDay ? scheduled / 2 : 0) : scheduled;
    }
    const mine = projects.filter((x) => x.crew.includes(p.employeeId)).map(({ crew: _crew, ...x }) => x);
    const flag: Flag = minutes > MAX_WEEKLY_MINUTES || mine.length > MAX_PROJECTS ? 'over' : mine.length && !minutes ? 'unavailable' : minutes && !mine.length ? 'under' : null;
    return { ...p, hours: Math.round(minutes / 6) / 10, leaveDays, projects: mine, flag };
  });
}
