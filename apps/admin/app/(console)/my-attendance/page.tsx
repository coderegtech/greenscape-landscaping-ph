import { ApiError, api } from '@greenscape/auth/api';
import { ClockCard, type Today } from '@greenscape/ui/components/clock-card';
import { z } from '@greenscape/validation';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import type { DayRecord } from '@/components/attendance-board';
import { EmployeeDays } from '@/components/employee-days';
import { can, getStaff } from '@/lib/session';
import { clockForm, selfieSlot } from './actions';

export const metadata: Metadata = { title: 'My attendance' };
export const dynamic = 'force-dynamic';

export default async function MyAttendancePage() {
  const me = await getStaff();
  if (!me || !can(me, 'attendance.self')) redirect('/');
  let today: Today;
  try {
    today = await api('/v1/me/attendance/today', z.custom<Today>());
  } catch (err) {
    if (!(err instanceof ApiError && err.code === 'NOT_AN_EMPLOYEE')) throw err;
    return (
      <div className="flex flex-col gap-3">
        <h2 className="text-3xl">My attendance</h2>
        <p className="max-w-xl text-ink-2" data-testid="not-employee">{err.message}</p>
        <p className="max-w-xl text-sm text-muted">HR does this under Employees, by saving an employee record with your sign-in email. A daily rate under Payroll then puts your hours into payroll.</p>
      </div>
    );
  }
  const records = await api('/v1/me/attendance', z.array(z.custom<DayRecord>()));
  return (
    <div className="flex flex-col gap-6">
      <h2 className="text-3xl">My attendance</h2>
      <ClockCard today={today} app="admin" punch={clockForm} uploadSlot={selfieSlot} />
      <section aria-labelledby="my-days" className="flex flex-col gap-3">
        <h3 id="my-days" className="text-xl">Last 30 days</h3>
        <EmployeeDays records={records} canEdit={false} />
      </section>
    </div>
  );
}
