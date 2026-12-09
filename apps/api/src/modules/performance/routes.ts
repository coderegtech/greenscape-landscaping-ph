// Performance: quarterly KPIs per employee (from attendance and projects) and one manager review per quarter.
// performance.read to view, performance.review to write (never your own); every write audited.
import { PerformanceReviewInput, Quarter, z } from '@greenscape/validation';
import { Router } from 'express';
import { audit } from '../../lib/audit.ts';
import type { Deps } from '../../lib/deps.ts';
import { AppError } from '../../lib/errors.ts';
import { registry } from '../../lib/openapi.ts';
import { currentAuth, requirePermission } from '../../middleware/auth.ts';
import { manilaDate } from '../attendance/time.ts';
import { kpis, quarterOf, quarterRange } from './compute.ts';

for (const [m, p, s] of [
  ['get', '/v1/performance', 'KPIs and review status of every active employee for ?quarter=YYYY-Qn (performance.read)'],
  ['get', '/v1/performance/employees/{id}', 'One employee: KPIs for ?quarter, that review, and review history (performance.read)'],
  ['put', '/v1/performance/employees/{id}/reviews/{quarter}', 'Write or edit the review for a quarter (performance.review; not your own)'],
] as const) registry.registerPath({ method: m, path: p, tags: ['performance'], auth: true, summary: s, responses: { 200: { description: 'ok' } } });

const ACTIVE = ['ACTIVE', 'PROBATION', 'ON_LEAVE'] as const;
const Id = z.string().uuid();
const D = (s: string) => new Date(`${s}T00:00:00Z`);
const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const name = (e: { firstName: string; lastName: string }) => `${e.firstName} ${e.lastName}`;
const reviewView = (r: { period: string; rating: number; notes: string; reviewerName: string; updatedAt: Date }) => ({ period: r.period, rating: r.rating, notes: r.notes, reviewerName: r.reviewerName, updatedAt: r.updatedAt });

export function performanceRoutes(deps: Deps) {
  const { db } = deps;
  const r = Router();
  const quarterParam = (q: unknown) => (q === undefined ? quarterOf(manilaDate(new Date())) : Quarter.parse(q));

  /** KPIs of these employees for a quarter, keyed by employee id. */
  async function kpisFor(ids: string[], q: string) {
    const { start, end } = quarterRange(q);
    const [records, crews] = await Promise.all([
      db.attendanceRecord.findMany({ where: { employeeId: { in: ids }, workDate: { gte: D(start), lt: D(end) } }, select: { employeeId: true, status: true, workedMinutes: true, lateMinutes: true, overtimeMinutes: true } }),
      db.projectCrew.findMany({ where: { employeeId: { in: ids } }, select: { employeeId: true, project: { select: { status: true, startDate: true, endDate: true } } } }),
    ]);
    return new Map(ids.map((id) => [id, kpis(
      records.filter((x) => x.employeeId === id),
      crews.filter((c) => c.employeeId === id).map((c) => ({ status: c.project.status, startDate: ymd(c.project.startDate), endDate: ymd(c.project.endDate) })),
      q,
    )]));
  }

  r.get('/', requirePermission('performance.read'), async (req, res) => {
    const quarter = quarterParam(req.query.quarter);
    const employees = await db.employee.findMany({ where: { employmentStatus: { in: [...ACTIVE] } }, orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }], select: { id: true, firstName: true, lastName: true, position: true, reviews: { where: { period: quarter } } } });
    const k = await kpisFor(employees.map((e) => e.id), quarter);
    res.json({ quarter, employees: employees.map((e) => ({ employeeId: e.id, name: name(e), position: e.position, kpis: k.get(e.id)!, review: e.reviews[0] ? reviewView(e.reviews[0]) : null })) });
  });

  r.get('/employees/:id', requirePermission('performance.read'), async (req, res) => {
    const id = Id.parse(req.params.id);
    const quarter = quarterParam(req.query.quarter);
    const e = await db.employee.findUnique({ where: { id }, select: { id: true, firstName: true, lastName: true, position: true, userId: true, reviews: { orderBy: { period: 'desc' } } } });
    if (!e) throw AppError.notFound('Employee not found');
    const auth = currentAuth(res);
    res.json({
      employeeId: e.id, name: name(e), position: e.position, quarter,
      kpis: (await kpisFor([e.id], quarter)).get(e.id)!,
      review: (() => { const x = e.reviews.find((v) => v.period === quarter); return x ? reviewView(x) : null; })(),
      history: e.reviews.map(reviewView),
      canReview: auth.permissions.has('performance.review') && e.userId !== auth.userId && quarterRange(quarter).start <= manilaDate(new Date()),
    });
  });

  r.put('/employees/:id/reviews/:quarter', requirePermission('performance.review'), async (req, res) => {
    const id = Id.parse(req.params.id);
    const quarter = Quarter.parse(req.params.quarter);
    const input = PerformanceReviewInput.parse(req.body);
    const auth = currentAuth(res);
    const e = await db.employee.findUnique({ where: { id }, select: { id: true, userId: true } });
    if (!e) throw AppError.notFound('Employee not found');
    if (e.userId === auth.userId) throw AppError.forbidden('You cannot review yourself.');
    if (quarterRange(quarter).start > manilaDate(new Date())) throw AppError.badRequest('That quarter has not started yet.');
    const me = await db.user.findUniqueOrThrow({ where: { id: auth.userId }, select: { email: true, employee: { select: { firstName: true, lastName: true } } } });
    const reviewerName = me.employee ? name(me.employee) : me.email;
    const out = await db.$transaction(async (tx) => {
      const before = await tx.performanceReview.findUnique({ where: { employeeId_period: { employeeId: id, period: quarter } } });
      const saved = await tx.performanceReview.upsert({
        where: { employeeId_period: { employeeId: id, period: quarter } },
        create: { employeeId: id, period: quarter, rating: input.rating, notes: input.notes, reviewerId: auth.userId, reviewerName },
        update: { rating: input.rating, notes: input.notes, reviewerId: auth.userId, reviewerName },
      });
      await audit(tx, req, res, { action: before ? 'performance.review.update' : 'performance.review.create', entityType: 'PerformanceReview', entityId: saved.id, before: before ? reviewView(before) : undefined, after: reviewView(saved) });
      return saved;
    });
    res.json(reviewView(out));
  });

  return r;
}
