import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app.ts';
import { closeDeps, type Deps } from '../../apps/api/src/lib/deps.ts';
import { punch } from '../../apps/api/src/modules/attendance/service.ts';
import { manilaInstant } from '../../apps/api/src/modules/attendance/time.ts';
import { keepSelfieSetting, testDeps } from './helpers.ts';
import { deleteAuthUsers, signedInUser } from './supabase.ts';

// Console users clock in with the same routes and records as employees. Uses the May 2027 payroll period.
const tag = `it${Date.now()}`;
const as = (t: string) => ({ Authorization: `Bearer ${t}` });
const PERIOD = new Date('2027-05-01T00:00:00Z');
let deps: Deps;
let app: ReturnType<typeof createApp>;
let restoreSelfie: (() => Promise<void>) | undefined;
const authIds: string[] = [];
let hr = '';
let admin = { token: '', email: '' };

async function staff(label: string, role: string) {
  const u = await signedInUser(`${label}-${tag}`);
  authIds.push(u.authUserId);
  await request(app).get('/v1/auth/me').set(as(u.token)).expect(200);
  const user = await deps.db.user.findUniqueOrThrow({ where: { authUserId: u.authUserId } });
  const row = await deps.db.role.findUniqueOrThrow({ where: { key: role } });
  await deps.db.userRole.create({ data: { userId: user.id, roleId: row.id } });
  await deps.cache.invalidateTags([`authz:user:${user.id}`]);
  return u;
}

beforeAll(async () => {
  deps = await testDeps();
  app = createApp(deps);
  restoreSelfie = await keepSelfieSetting(deps.db);
  hr = (await staff('hr', 'hr_manager')).token;
  admin = await staff('boss', 'admin');
  await deps.db.payrollRun.deleteMany({ where: { periodStart: PERIOD } });
});
afterAll(async () => {
  const db = deps.db;
  await restoreSelfie?.();
  await db.payrollRun.deleteMany({ where: { periodStart: PERIOD } });
  const ids = (await db.employee.findMany({ where: { lastName: tag }, select: { id: true } })).map((e) => e.id);
  await db.attendanceRecord.deleteMany({ where: { employeeId: { in: ids } } });
  await db.employee.deleteMany({ where: { id: { in: ids } } });
  const users = await db.user.findMany({ where: { authUserId: { in: authIds } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { actorId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
  await deleteAuthUsers(authIds);
  await closeDeps(deps);
});

const link = async (email: string, no: string) =>
  (await request(app).post('/v1/hr/employees').set(as(hr)).send({ employeeNo: `ST-${tag.slice(-8).toUpperCase()}-${no.toUpperCase()}`, firstName: no, lastName: tag, email, employmentStatus: 'ACTIVE' }).expect(201)).body.id as string;
const clockIn = (token: string) => request(app).post('/v1/me/attendance/punch').set(as(token)).send({ type: 'IN' });

describe('console users clock in and are paid like employees', () => {
  it('an administrator needs an employee record; then the day shows on the board and in payroll', async () => {
    const refused = await clockIn(admin.token).expect(403);
    expect(refused.body.error.code).toBe('NOT_AN_EMPLOYEE');

    const employeeId = await link(admin.email, 'Boss');
    await clockIn(admin.token).expect(201);
    const { body: board } = await request(app).get('/v1/hr/attendance').set(as(hr)).expect(200);
    expect(board.rows.find((r: { employeeId: string }) => r.employeeId === employeeId).record.punches).toMatchObject([{ type: 'IN' }]);

    // Hours come through the service: the API only takes the server's clock.
    await punch(deps, employeeId, 'IN', undefined, manilaInstant('2027-05-03', '08:00'));
    await punch(deps, employeeId, 'OUT', undefined, manilaInstant('2027-05-03', '16:00'));
    await request(app).put(`/v1/payroll/rates/${employeeId}`).set(as(hr)).send({ dailyRate: '800.00', effectiveFrom: '2027-01-01' }).expect(200);
    const run = await request(app).post('/v1/payroll/runs').set(as(hr)).send({ date: '2027-05-03' }).expect(201);
    const { body } = await request(app).get(`/v1/payroll/runs/${run.body.id}`).set(as(hr)).expect(200);
    expect(body.payslips.find((s: { employeeId: string }) => s.employeeId === employeeId)).toMatchObject({ workedMinutes: 480, basicCentavos: 80000 });
  });

  it('a staff role without clock-in is refused until HR links an employee record', async () => {
    const editor = await staff('editor', 'content_manager');
    const refused = await clockIn(editor.token).expect(403);
    expect(refused.body.error.code).not.toBe('NOT_AN_EMPLOYEE'); // no attendance.self at all
    await link(editor.email, 'Editor');
    await clockIn(editor.token).expect(201);
  });
});
