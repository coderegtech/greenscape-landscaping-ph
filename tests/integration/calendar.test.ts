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
const ids = { employee: '', schedule: '', project: '', leave: '', leaveType: '' };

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
  tok.admin = await withRoles('admin', ['admin']);
  tok.shop = await withRoles('shop', ['ecommerce_manager']);
  tok.content = await withRoles('content', ['content_manager']);
  const db = deps.db;
  ids.employee = (await db.employee.create({ data: { employeeNo: `C-${tag}`, firstName: 'Cal', lastName: tag } })).id;
  // A Monday-only 08:00-17:00 shift; 2027-03-01 is a Monday.
  ids.schedule = (await db.workSchedule.create({ data: { name: `Cal ${tag}`, shifts: { create: [{ weekday: 1, startTime: '08:00', endTime: '17:00', breakMinutes: 60 }] } } })).id;
  await db.scheduleAssignment.create({ data: { employeeId: ids.employee, scheduleId: ids.schedule, effectiveFrom: D('2027-01-01') } });
  ids.project = (await db.project.create({ data: { number: `PRJ-${tag}`, name: `Cal project ${tag}`, clientName: 'C', siteAddress: 'S', startDate: D('2027-02-25'), endDate: D('2027-03-03') } })).id;
  ids.leaveType = (await db.leaveType.create({ data: { key: `cal-${tag}`, name: 'Calendar test leave', defaultDaysPerYear: 5 } })).id;
  ids.leave = (await db.leaveRequest.create({ data: { employeeId: ids.employee, leaveTypeId: ids.leaveType, startDate: D('2027-03-02'), endDate: D('2027-03-02'), days: 1, status: 'APPROVED' } })).id;
});
afterAll(async () => {
  const db = deps.db;
  await db.leaveRequest.deleteMany({ where: { id: ids.leave } });
  await db.leaveType.deleteMany({ where: { id: ids.leaveType } });
  await db.project.deleteMany({ where: { id: ids.project } });
  await db.scheduleAssignment.deleteMany({ where: { employeeId: ids.employee } });
  await db.workSchedule.deleteMany({ where: { id: ids.schedule } });
  await db.employee.deleteMany({ where: { id: ids.employee } });
  const users = await db.user.findMany({ where: { authUserId: { in: authIds } }, select: { id: true } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
  await deleteAuthUsers(authIds);
  await closeDeps(deps);
});

describe('calendar', () => {
  const get = (t: string, from = '2027-03-01', to = '2027-03-07') => request(app).get(`/v1/calendar?from=${from}&to=${to}`).set(as(t));

  it('combines projects, approved leave and shifts for someone who may see them all', async () => {
    const { body } = await get(tok.admin!).expect(200);
    expect(body.events).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'project', id: ids.project, start: '2027-02-25', end: '2027-03-03' }),
      expect.objectContaining({ kind: 'leave', id: ids.leave, start: '2027-03-02' }),
    ]));
    expect(body.roster['2027-03-01']).toEqual(expect.arrayContaining([expect.objectContaining({ employeeId: ids.employee, start: '08:00', minutes: 480 })]));
    expect(body.roster['2027-03-02'].some((e: { employeeId: string }) => e.employeeId === ids.employee)).toBe(false); // Monday-only shift
  });

  it('leaves out what the caller may not see', async () => {
    const { body } = await get(tok.shop!).expect(200); // projects and orders, but no leave or employee records
    expect(body.events.some((e: { kind: string }) => e.kind === 'leave')).toBe(false);
    expect(body.events.some((e: { id: string }) => e.id === ids.project)).toBe(true);
    expect(body.roster).toBeNull();
    await get(tok.content!).expect(403);
  });

  it('refuses ranges longer than six weeks or backwards', async () => {
    await get(tok.admin!, '2027-01-01', '2027-03-01').expect(400);
    await get(tok.admin!, '2027-03-07', '2027-03-01').expect(400);
  });
});
