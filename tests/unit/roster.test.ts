import { describe, expect, it } from 'vitest';
import { daysBetween, roster, shiftMinutes } from '../../apps/api/src/modules/calendar/roster.ts';

const day = (weekday: number, startTime = '08:00', endTime = '17:00') => ({ weekday, startTime, endTime, breakMinutes: 60 });

describe('roster', () => {
  it('counts paid minutes, overnight shifts included', () => {
    expect(shiftMinutes(day(1))).toBe(480);
    expect(shiftMinutes({ weekday: 1, startTime: '22:00', endTime: '06:00', breakMinutes: 30 })).toBe(450);
  });

  it('uses the latest assignment in effect each day', () => {
    // 2026-12-07 is a Monday.
    const r = roster([
      { employeeId: 'a', name: 'Ana', effectiveFrom: '2026-01-01', effectiveTo: null, shifts: [day(1), day(2)] },
      { employeeId: 'a', name: 'Ana', effectiveFrom: '2026-12-08', effectiveTo: null, shifts: [day(3, '06:00', '10:00')] }, // from Tuesday: Wednesdays only
      { employeeId: 'b', name: 'Ben', effectiveFrom: '2026-01-01', effectiveTo: '2026-12-07', shifts: [day(1), day(2)] },
    ], daysBetween('2026-12-07', '2026-12-09'));
    expect(r['2026-12-07']!.map((e) => e.name)).toEqual(['Ana', 'Ben']);
    expect(r['2026-12-08']).toEqual([]);
    expect(r['2026-12-09']).toEqual([{ employeeId: 'a', name: 'Ana', start: '06:00', end: '10:00', minutes: 180 }]);
  });
});
