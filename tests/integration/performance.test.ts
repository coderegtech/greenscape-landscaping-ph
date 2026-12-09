import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app.ts';
import { closeDeps, type Deps } from '../../apps/api/src/lib/deps.ts';
import { testDeps } from './helpers.ts';
import { deleteAuthUsers, signedInUser } from './supabase.ts';

const tag = `it${Date.now()}`;
const as = (t: string) => ({ Authorization: `Bearer ${t}` });
const D = (s: string) => new Date(`${s}T00:00:00Z`);
let deps: Deps;
let app: ReturnType<typeof createApp>;
const authIds: string[] = [];
const tok: Record<string, string> = {};
const ids = { worker: '', hrSelf: '' };

async function withRoles(label: string, roles: string[]) {
  const u = await signedInUser(`${label}-${tag}`);
  authIds.push(u.authUserId);
  await request(app).get('/v1/auth/me').set(as(u.token)).expect(200);
  const user = await deps.db.user.findUniqueOrThrow({ where: { authUserId: u.authUserId } });
  const rows = await deps.db.role.findMany({ where: { key: { in: roles } } });
  await deps.db.userRole.createMany({ data: rows.map((r) => ({ userId: user.id, roleId: r.id })), skipDuplicates: true });
  await deps.cache.invalidateTags([`authz:user:${user.id}`]);
  return { token: u.token, userId: user.id };
}

beforeAll(async () => {
  deps = await testDeps();
  app = createApp(deps);
  const hr = await withRoles('hr', ['hr_manager']);
  tok.hr = hr.token;
  tok.shop = (await withRoles('shop', ['ecommerce_manager'])).token;
  const db = deps.db;
  ids.worker = (await db.employee.create({ data: { employeeNo: `PERF-${tag}-1`, firstName: 'Worker', lastName: tag } })).id;
  ids.hrSelf = (await db.employee.create({ data: { employeeNo: `PERF-${tag}-2`, firstName: 'HR', lastName: tag, userId: hr.userId } })).id;
  await db.attendanceRecord.createMany({ data: [
    { employeeId: ids.worker, workDate: D('2026-07-06'), status: 'PRESENT', workedMinutes: 480 },
    { employeeId: ids.worker, workDate: D('2026-07-07'), status: 'LATE', workedMinutes: 450, lateMinutes: 30 },
    { employeeId: ids.worker, workDate: D('2026-07-08'), status: 'ABSENT' },
  ] });
});
afterAll(async () => {
  const db = deps.db;
  await db.attendanceRecord.deleteMany({ where: { employeeId: { in: Object.values(ids) } } });
  await db.employee.deleteMany({ where: { id: { in: Object.values(ids) } } }); // reviews cascade
  const users = await db.user.findMany({ where: { authUserId: { in: authIds } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { actorId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
  await deleteAuthUsers(authIds);
  await closeDeps(deps);
});

describe('performance', () => {
  it('is for HR and administrators', async () => {
    await request(app).get('/v1/performance').set(as(tok.shop!)).expect(403);
    await request(app).put(`/v1/performance/employees/${ids.worker}/reviews/2026-Q3`).set(as(tok.shop!)).send({ rating: 4, notes: 'Steady and reliable work.' }).expect(403);
  });

  it('computes KPIs per quarter', async () => {
    const list = await request(app).get('/v1/performance?quarter=2026-Q3').set(as(tok.hr!)).expect(200);
    const row = list.body.employees.find((e: { employeeId: string }) => e.employeeId === ids.worker);
    expect(row.kpis).toMatchObject({ workedDays: 2, absentDays: 1, lateDays: 1, hours: 15.5 });
    expect(row.kpis.attendanceRate).toBeCloseTo(2 / 3);
    expect(row.review).toBeNull();
    await request(app).get('/v1/performance?quarter=2026-Q5').set(as(tok.hr!)).expect(400);
  });

  it('writes, then edits a review, auditing both; refuses self-review and future quarters', async () => {
    const url = `/v1/performance/employees/${ids.worker}/reviews/2026-Q3`;
    await request(app).put(url).set(as(tok.hr!)).send({ rating: 6, notes: 'Too high a rating here.' }).expect(400);
    await request(app).put(url).set(as(tok.hr!)).send({ rating: 3, notes: 'short' }).expect(400);
    expect((await request(app).put(url).set(as(tok.hr!)).send({ rating: 3, notes: 'Reliable, but late once in July.' }).expect(200)).body).toMatchObject({ rating: 3, period: '2026-Q3' });
    expect((await request(app).put(url).set(as(tok.hr!)).send({ rating: 4, notes: 'Reliable; punctuality improved.' }).expect(200)).body.rating).toBe(4);

    const detail = await request(app).get(`/v1/performance/employees/${ids.worker}?quarter=2026-Q3`).set(as(tok.hr!)).expect(200);
    expect(detail.body).toMatchObject({ canReview: true, review: { rating: 4, reviewerName: `HR ${tag}` } });
    expect(detail.body.history).toHaveLength(1);
    const review = await deps.db.performanceReview.findFirstOrThrow({ where: { employeeId: ids.worker } });
    expect((await deps.db.auditLog.findMany({ where: { entityId: review.id }, orderBy: { createdAt: 'asc' } })).map((a) => a.action)).toEqual(['performance.review.create', 'performance.review.update']);

    await request(app).put(`/v1/performance/employees/${ids.hrSelf}/reviews/2026-Q3`).set(as(tok.hr!)).send({ rating: 5, notes: 'I am simply the best.' }).expect(403);
    expect((await request(app).get(`/v1/performance/employees/${ids.hrSelf}?quarter=2026-Q3`).set(as(tok.hr!)).expect(200)).body.canReview).toBe(false);
    await request(app).put(`/v1/performance/employees/${ids.worker}/reviews/2099-Q1`).set(as(tok.hr!)).send({ rating: 3, notes: 'Reviewing the future.' }).expect(400);
  });
});
