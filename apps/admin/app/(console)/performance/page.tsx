import { api } from '@greenscape/auth/api';
import { EmptyState, PageHeader } from '@greenscape/ui/layout/dashboard';
import { z } from '@greenscape/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Stars } from '@/components/stars';
import { Kpis, LOW, Review, pct, quarterLabel, shiftQuarter } from '@/lib/performance';
import { can, getStaff } from '@/lib/session';

export const metadata: Metadata = { title: 'Performance' };
export const dynamic = 'force-dynamic';

const List = z.object({ quarter: z.string(), employees: z.array(z.object({ employeeId: z.string(), name: z.string(), position: z.string().nullable(), kpis: Kpis, review: Review.nullable() })) });

export default async function PerformancePage({ searchParams }: { searchParams: Promise<{ quarter?: string }> }) {
  const me = await getStaff();
  if (!me || !can(me, 'performance.read')) redirect('/');
  const q = (await searchParams).quarter;
  const data = await api(`/v1/performance${q && /^\d{4}-Q[1-4]$/.test(q) ? `?quarter=${q}` : ''}`, List);
  const current = (await api('/v1/performance', List.pick({ quarter: true }).passthrough())).quarter;
  const reviewed = data.employees.filter((e) => e.review).length;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Performance" description="Attendance, punctuality, hours and projects per quarter, from the records you already keep, plus a manager review." />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Quarter" className="flex items-center gap-3 text-sm">
          <Link href={`/performance?quarter=${shiftQuarter(data.quarter, -1)}`} aria-label="Previous quarter">←</Link>
          <span className="font-semibold">{quarterLabel(data.quarter)}</span>
          {data.quarter < current && <Link href={`/performance?quarter=${shiftQuarter(data.quarter, 1)}`} aria-label="Next quarter">→</Link>}
        </nav>
        <p className="text-sm text-ink-2">{reviewed} of {data.employees.length} reviewed</p>
      </div>
      {data.employees.length ? (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3" data-testid="performance">
          {data.employees.map((e) => (
            <li key={e.employeeId} className="relative flex flex-col gap-3 rounded-2xl border border-rule bg-paper-3 p-4 hover:bg-paper-2">
              <span className="flex items-start justify-between gap-2">
                <span className="flex min-w-0 flex-col">
                  <Link href={`/performance/${e.employeeId}?quarter=${data.quarter}`} className="truncate font-semibold text-ink no-underline after:absolute after:inset-0">{e.name}</Link>
                  {e.position && <span className="text-xs text-muted">{e.position}</span>}
                </span>
                {e.review ? <Stars rating={e.review.rating} /> : <span className="shrink-0 text-xs text-muted">Not reviewed</span>}
              </span>
              <dl className="tabular grid grid-cols-4 gap-2 text-sm">
                {([['Attendance', pct(e.kpis.attendanceRate), e.kpis.attendanceRate], ['On time', pct(e.kpis.onTimeRate), e.kpis.onTimeRate], ['Hours', String(e.kpis.hours), null], ['Projects', String(e.kpis.projects), null]] as const).map(([k, v, rate]) => (
                  <div key={k} className="flex flex-col"><dt className="text-xs text-muted">{k}</dt><dd className={rate !== null && rate < LOW ? 'tone-orange font-semibold text-(--tone-ink)' : 'font-semibold'}>{v}</dd></div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
      ) : <EmptyState variant="employees" title="No active employees">Add employees first; their KPIs appear here.</EmptyState>}
    </div>
  );
}
