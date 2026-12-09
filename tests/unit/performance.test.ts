import { describe, expect, it } from 'vitest';
import { kpis, quarterOf, quarterRange } from '../../apps/api/src/modules/performance/compute.ts';

const day = (status: string, workedMinutes = 0, lateMinutes = 0, overtimeMinutes = 0) => ({ status, workedMinutes, lateMinutes, overtimeMinutes });

describe('performance KPIs', () => {
  it('maps quarters to date ranges', () => {
    expect(quarterRange('2026-Q1')).toEqual({ start: '2026-01-01', end: '2026-04-01' });
    expect(quarterRange('2026-Q4')).toEqual({ start: '2026-10-01', end: '2027-01-01' });
    expect([quarterOf('2026-03-31'), quarterOf('2026-04-01'), quarterOf('2026-12-09')]).toEqual(['2026-Q1', '2026-Q2', '2026-Q4']);
  });
  it('counts attendance, punctuality, hours and projects', () => {
    const k = kpis(
      [day('PRESENT', 480), day('LATE', 450, 30), day('APPROVED', 540, 0, 60), day('ABSENT'), day('ON_LEAVE'), day('HOLIDAY'), day('OPEN'), day('INCOMPLETE', 240)],
      [{ status: 'DONE', startDate: '2026-09-20', endDate: '2026-10-05' }, { status: 'ACTIVE', startDate: '2026-12-01', endDate: null }, { status: 'DONE', startDate: '2026-01-01', endDate: '2026-02-01' }],
      '2026-Q4',
    );
    expect(k).toEqual({ workedDays: 4, absentDays: 1, leaveDays: 1, lateDays: 1, incompleteDays: 1, hours: 28.5, overtimeHours: 1, lateMinutes: 30, attendanceRate: 0.8, onTimeRate: 0.75, projects: 2, projectsDone: 1 });
  });
  it('has no rates when there is nothing to measure', () => {
    expect(kpis([day('ON_LEAVE')], [], '2026-Q4')).toMatchObject({ attendanceRate: null, onTimeRate: null, workedDays: 0 });
  });
});
