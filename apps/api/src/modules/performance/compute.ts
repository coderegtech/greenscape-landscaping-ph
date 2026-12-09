// Quarterly KPIs from attendance records and project crew assignments. Pure, so it is unit-tested on its own.
export interface DayRecord { status: string; workedMinutes: number; lateMinutes: number; overtimeMinutes: number }
export interface CrewProject { status: string; startDate: string | null; endDate: string | null }
export interface Kpis {
  workedDays: number; absentDays: number; leaveDays: number; lateDays: number; incompleteDays: number;
  hours: number; overtimeHours: number; lateMinutes: number;
  attendanceRate: number | null; onTimeRate: number | null; // 0–1, null when there is nothing to measure
  projects: number; projectsDone: number;
}

const WORKED = new Set(['PRESENT', 'LATE', 'APPROVED', 'INCOMPLETE']);

/** 2026-Q4 → first day and the first day after it (YYYY-MM-DD). */
export function quarterRange(q: string) {
  const [y, n] = [Number(q.slice(0, 4)), Number(q.slice(6))];
  const start = `${y}-${String((n - 1) * 3 + 1).padStart(2, '0')}-01`;
  const end = n === 4 ? `${y + 1}-01-01` : `${y}-${String(n * 3 + 1).padStart(2, '0')}-01`;
  return { start, end };
}
export const quarterOf = (ymd: string) => `${ymd.slice(0, 4)}-Q${Math.floor((Number(ymd.slice(5, 7)) - 1) / 3) + 1}`;

export function kpis(records: DayRecord[], projects: CrewProject[], q: string): Kpis {
  const worked = records.filter((r) => WORKED.has(r.status));
  const absentDays = records.filter((r) => r.status === 'ABSENT').length;
  const lateDays = worked.filter((r) => r.lateMinutes > 0).length;
  const { start, end } = quarterRange(q);
  const inQuarter = projects.filter((p) => (!p.startDate || p.startDate < end) && (!p.endDate || p.endDate >= start));
  const sum = (k: 'workedMinutes' | 'overtimeMinutes' | 'lateMinutes') => worked.reduce((n, r) => n + r[k], 0);
  return {
    workedDays: worked.length,
    absentDays,
    leaveDays: records.filter((r) => r.status === 'ON_LEAVE').length,
    lateDays,
    incompleteDays: records.filter((r) => r.status === 'INCOMPLETE').length,
    hours: Math.round(sum('workedMinutes') / 6) / 10,
    overtimeHours: Math.round(sum('overtimeMinutes') / 6) / 10,
    lateMinutes: sum('lateMinutes'),
    attendanceRate: worked.length + absentDays ? worked.length / (worked.length + absentDays) : null,
    onTimeRate: worked.length ? (worked.length - lateDays) / worked.length : null,
    projects: inQuarter.length,
    projectsDone: inQuarter.filter((p) => p.status === 'DONE').length,
  };
}
