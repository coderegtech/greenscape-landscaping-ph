import { describe, expect, it } from 'vitest';
import { workload } from '../../apps/api/src/modules/workload/compute.ts';

const days = ['2027-03-01', '2027-03-02', '2027-03-03'];
const shift = (employeeId: string, minutes: number) => ({ employeeId, name: employeeId, start: '08:00', end: '17:00', minutes });
const roster = Object.fromEntries(days.map((d) => [d, [shift('a', 480), shift('b', 480), shift('c', 480), shift('d', 1200), shift('f', 480)]]));
const people = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ employeeId: id, name: id, position: null }));
const proj = (id: string, crew: string[]) => ({ id, number: id, name: id, status: 'ACTIVE', crew });

describe('workload', () => {
  const rows = Object.fromEntries(workload(people, days, roster, [
    { employeeId: 'b', start: '2027-03-02', end: '2027-03-02', halfDay: false },
    { employeeId: 'b', start: '2027-03-03', end: '2027-03-03', halfDay: true },
    { employeeId: 'e', start: '2027-03-01', end: '2027-03-03', halfDay: false }, // not scheduled anyway: no leave days counted
  ], [proj('p1', ['a', 'b', 'c', 'e']), proj('p2', ['c']), proj('p3', ['c'])]).map((r) => [r.employeeId, r]));

  it('takes approved leave off scheduled hours', () => {
    expect(rows.a).toMatchObject({ hours: 24, leaveDays: 0, flag: null });
    expect(rows.b).toMatchObject({ hours: 12, leaveDays: 1.5, flag: null });
  });
  it('flags over, under and unavailable', () => {
    expect(rows.c!.flag).toBe('over'); // three projects
    expect(rows.d).toMatchObject({ hours: 60, flag: 'over' }); // over 48 h, and no project
    expect(rows.e).toMatchObject({ hours: 0, flag: 'unavailable' }); // crew, but no hours this week
    expect(rows.f).toMatchObject({ hours: 24, flag: 'under' }); // working, on no project
  });
});
