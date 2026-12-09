import { ApiError, api } from '@greenscape/auth/api';
import { PageHeader } from '@greenscape/ui/layout/dashboard';
import { RATING_LABELS, z } from '@greenscape/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ReviewForm } from '@/components/review-form';
import { Stars } from '@/components/stars';
import { when } from '@/lib/format';
import { Kpis, LOW, Review, pct, quarterLabel, shiftQuarter } from '@/lib/performance';
import { can, getStaff } from '@/lib/session';

export const metadata: Metadata = { title: 'Performance review' };
export const dynamic = 'force-dynamic';

const Detail = z.object({ employeeId: z.string(), name: z.string(), position: z.string().nullable(), quarter: z.string(), kpis: Kpis, review: Review.nullable(), history: z.array(Review), canReview: z.boolean() });

export default async function PerformanceDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ quarter?: string }> }) {
  const me = await getStaff();
  if (!me || !can(me, 'performance.read')) redirect('/');
  const { id } = await params;
  const q = (await searchParams).quarter;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const d = await api(`/v1/performance/employees/${id}${q && /^\d{4}-Q[1-4]$/.test(q) ? `?quarter=${q}` : ''}`, Detail).catch((e) => { if (e instanceof ApiError && e.status === 404) notFound(); throw e; });
  const k = d.kpis;
  const figures = [
    ['Attendance', pct(k.attendanceRate), `${k.workedDays} worked, ${k.absentDays} absent`, k.attendanceRate],
    ['On time', pct(k.onTimeRate), `late ${k.lateDays} day${k.lateDays === 1 ? '' : 's'}, ${k.lateMinutes} min in all`, k.onTimeRate],
    ['Hours worked', String(k.hours), `${k.overtimeHours} h overtime recorded`, null],
    ['Leave', String(k.leaveDays), 'approved leave days', null],
    ['Missed punches', String(k.incompleteDays), 'days with an incomplete record', null],
    ['Projects', String(k.projects), `${k.projectsDone} done`, null],
  ] as const;

  return (
    <div className="flex flex-col gap-6">
      <Link href={`/performance?quarter=${d.quarter}`} className="text-sm">← All employees</Link>
      <PageHeader title={d.name} description={d.position ?? undefined} />
      <nav aria-label="Quarter" className="flex items-center gap-3 text-sm">
        <Link href={`/performance/${id}?quarter=${shiftQuarter(d.quarter, -1)}`} aria-label="Previous quarter">←</Link>
        <span className="font-semibold">{quarterLabel(d.quarter)}</span>
        <Link href={`/performance/${id}?quarter=${shiftQuarter(d.quarter, 1)}`} aria-label="Next quarter">→</Link>
      </nav>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3" data-testid="kpis">
        {figures.map(([label, value, note, rate]) => (
          <div key={label} className="flex flex-col gap-1 rounded-2xl border border-rule bg-paper-3 p-4">
            <dt className="text-xs text-muted">{label}</dt>
            <dd className={`tabular text-xl font-semibold ${rate !== null && rate < LOW ? 'tone-orange text-(--tone-ink)' : ''}`}>{value}</dd>
            <dd className="text-xs text-ink-2">{note}</dd>
          </div>
        ))}
      </dl>
      <section aria-labelledby="review-h" className="flex flex-col gap-3 border-t border-rule pt-6">
        <h3 id="review-h" className="font-semibold">Review for {quarterLabel(d.quarter)}</h3>
        {d.review && (
          <div className="flex flex-col gap-1 text-sm" data-testid="current-review">
            <span className="flex items-center gap-2"><Stars rating={d.review.rating} /> {RATING_LABELS[d.review.rating as keyof typeof RATING_LABELS]}</span>
            <span className="text-xs text-muted">By {d.review.reviewerName}, {when(d.review.updatedAt)}</span>
            {!d.canReview && <p className="whitespace-pre-line">{d.review.notes}</p>}
          </div>
        )}
        {d.canReview
          ? <ReviewForm key={d.quarter} employeeId={d.employeeId} quarter={d.quarter} initial={d.review && { rating: d.review.rating, notes: d.review.notes }} />
          : !d.review && <p className="text-sm text-muted">{can(me, 'performance.review') ? 'You cannot review yourself, or this quarter has not started.' : 'Not reviewed yet.'}</p>}
      </section>
      {d.history.length > 0 && (
        <section aria-labelledby="hist-h" className="flex flex-col gap-3">
          <h3 id="hist-h" className="font-semibold">All reviews</h3>
          <ul className="flex flex-col divide-y divide-rule rounded-2xl border border-rule bg-paper-3">
            {d.history.map((r) => (
              <li key={r.period} className="flex flex-col gap-1 p-4 text-sm">
                <span className="flex flex-wrap items-center justify-between gap-2"><Link href={`/performance/${id}?quarter=${r.period}`} className="font-semibold">{quarterLabel(r.period)}</Link><Stars rating={r.rating} /></span>
                <p className="line-clamp-3 whitespace-pre-line text-ink-2">{r.notes}</p>
                <span className="text-xs text-muted">By {r.reviewerName}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
