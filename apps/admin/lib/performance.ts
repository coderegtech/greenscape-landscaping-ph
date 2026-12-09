import { z } from '@greenscape/validation';

export const Kpis = z.object({
  workedDays: z.number(), absentDays: z.number(), leaveDays: z.number(), lateDays: z.number(), incompleteDays: z.number(),
  hours: z.number(), overtimeHours: z.number(), lateMinutes: z.number(),
  attendanceRate: z.number().nullable(), onTimeRate: z.number().nullable(), projects: z.number(), projectsDone: z.number(),
});
export type Kpis = z.infer<typeof Kpis>;
export const Review = z.object({ period: z.string(), rating: z.number(), notes: z.string(), reviewerName: z.string(), updatedAt: z.string() });
export const pct = (v: number | null) => (v === null ? '—' : `${Math.round(v * 100)}%`);
/** 2026-Q4 → 2027-Q1 (by = 1) or 2026-Q3 (by = -1). */
export function shiftQuarter(q: string, by: number) {
  const i = Number(q.slice(0, 4)) * 4 + Number(q.slice(6)) - 1 + by;
  return `${Math.floor(i / 4)}-Q${(i % 4) + 1}`;
}
export const quarterLabel = (q: string) => `${q.slice(5)} ${q.slice(0, 4)}`;
/** Rate below this is shown in orange. */
export const LOW = 0.9;
