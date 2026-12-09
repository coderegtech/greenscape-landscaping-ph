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
const ids = { busy: '', idle: '', schedule: '', project: '', leave: '', leaveType: '' };

async function withRoles(label: string, roles: string[]) {
  const u = await signedInUser(`${label}-${tag}`);
  authIds.push(u.authUserId);
  await request(app).get('/v1/auth/me').set(as(u.token)).expect(200);
  const user = await deps.db.user.findUniqueOrThrow({ where: { authUserId: u.authUserId } });
  const rows = await deps.db.role.findMany({ where: { key: { in: roles } } });
  await deps.db.userRole.createMany({ data: rows.map((r) => ({ userId: user.id, roleId: r.id })), skipDuplicates: true });
  await deps.cache.invalidateTags([`authz:user:${user.id}`]);
  return u.token;
}

beforeAll(async () => {
  deps = await testDeps();
  app = createApp(deps);
  tok.hr = await withRoles('hr', ['hr_manager']);
  tok.shop = await withRoles('shop', ['ecommerce_manager']);
  const db = deps.db;
  ids.busy = (await db.employee.create({ data: { employeeNo: `W-${tag}-1`, firstName: 'Busy', lastName: tag } })).id;
  ids.idle = (await db.employee.create({ data: { employeeNo: `W-${tag}-2`, firstName: 'Idle', lastName: tag } })).id;
  // Mon–Fri 08:00–17:00 with an hour's break: 8 h a day, 40 h a week.
  ids.schedule = (await db.workSchedule.create({ data: { name: `W ${tag}`, shifts: { create: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, startTime: '08:00', endTime: '17:00', breakMinutes: 60 })) } } })).id;
  await db.scheduleAssignment.createMany({ data: [ids.busy, ids.idle].map((employeeId) => ({ employeeId, scheduleId: ids.schedule, effectiveFrom: D('2027-01-01') })) });
  ids.project = (await db.project.create({ data: { number: `PRJ-W-${tag}`, name: `W project ${tag}`, clientName: 'C', siteAddress: 'S', status: 'ACTIVE', startDate: D('2027-03-01'), endDate: D('2027-03-20'), crew: { create: [{ employeeId: ids.busy }] } } })).id;
  ids.leaveType = (await db.leaveType.create({ data: { key: `w-${tag}`, name: 'Workload test leave', defaultDaysPerYear: 5 } })).id;
  ids.leave = (await db.leaveRequest.create({ data: { employeeId: ids.busy, leaveTypeId: ids.leaveType, startDate: D('2027-03-10'), endDate: D('2027-03-10'), days: 1, status: 'APPROVED' } })).id;
});
afterAll(async () => {
  const db = deps.db;
  await db.leaveRequest.deleteMany({ where: { id: ids.leave } });
  await db.leaveType.deleteMany({ where: { id: ids.leaveType } });
  await db.project.deleteMany({ where: { id: ids.project } });
  await db.scheduleAssignment.deleteMany({ where: { employeeId: { in: [ids.busy, ids.idle] } } });
  await db.workSchedule.deleteMany({ where: { id: ids.schedule } });
  await db.employee.deleteMany({ where: { id: { in: [ids.busy, ids.idle] } } });
  const users = await db.user.findMany({ where: { authUserId: { in: authIds } }, select: { id: true } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
  await deleteAuthUsers(authIds);
  await closeDeps(deps);
});

describe('workload', () => {
  it('shows a Monday-to-Sunday week of hours, leave and projects', async () => {
    const { body } = await request(app).get('/v1/workload?week=2027-03-11').set(as(tok.hr!)).expect(200); // a Thursday
    expect(body).toMatchObject({ from: '2027-03-08', to: '2027-03-14', maxHours: 48 });
    const row = (id: string) => body.people.find((p: { employeeId: string }) => p.employeeId === id);
    expect(row(ids.busy)).toMatchObject({ hours: 32, leaveDays: 1, flag: null, projects: [expect.objectContaining({ id: ids.project })] });
    expect(row(ids.idle)).toMatchObject({ hours: 40, projects: [], flag: 'under' });
  });

  it('needs employee records', async () => {
    await request(app).get('/v1/workload').set(as(tok.shop!)).expect(403);
  });
});
