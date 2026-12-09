import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app.ts';
import { closeDeps, type Deps } from '../../apps/api/src/lib/deps.ts';
import { testDeps } from './helpers.ts';
import { deleteAuthUsers, signedInUser } from './supabase.ts';

// Uses April 2027 periods; payroll runs are unique per period, so this file cleans up after itself.
const tag = `it${Date.now()}`;
const as = (t: string) => ({ Authorization: `Bearer ${t}` });
const D = (s: string) => new Date(`${s}T00:00:00Z`);
let deps: Deps;
let app: ReturnType<typeof createApp>;
const authIds: string[] = [];
const tok: Record<string, string> = {};
const ids = { paid: '', unpaid: '', leaveType: '', leave: '' };
const runIds: string[] = [];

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
  tok.admin = await withRoles('admin', ['admin']);
  tok.owner = await withRoles('owner', ['super_admin']);
  tok.shop = await withRoles('shop', ['ecommerce_manager']);
  const db = deps.db;
  await db.payrollRun.deleteMany({ where: { periodStart: { in: [D('2027-04-01'), D('2027-04-16')] } } });
  ids.paid = (await db.employee.create({ data: { employeeNo: `PAY-${tag}-1`, firstName: 'Paid', lastName: tag } })).id;
  ids.unpaid = (await db.employee.create({ data: { employeeNo: `PAY-${tag}-2`, firstName: 'NoRate', lastName: tag } })).id;
  // Three full days worked and one day of approved leave in 1–15 April 2027.
  await db.attendanceRecord.createMany({ data: ['2027-04-05', '2027-04-07', '2027-04-08'].map((d) => ({ employeeId: ids.paid, workDate: D(d), status: 'PRESENT' as const, workedMinutes: 480 })) });
  await db.attendanceRecord.create({ data: { employeeId: ids.paid, workDate: D('2027-04-06'), status: 'ON_LEAVE' } });
  ids.leaveType = (await db.leaveType.create({ data: { key: `pay-${tag}`, name: 'Payroll test leave', defaultDaysPerYear: 5 } })).id;
  ids.leave = (await db.leaveRequest.create({ data: { employeeId: ids.paid, leaveTypeId: ids.leaveType, startDate: D('2027-04-06'), endDate: D('2027-04-06'), days: 1, status: 'APPROVED' } })).id;
});
afterAll(async () => {
  const db = deps.db;
  await db.payrollRun.deleteMany({ where: { id: { in: runIds } } });
  await db.leaveRequest.deleteMany({ where: { id: ids.leave } });
  await db.leaveType.deleteMany({ where: { id: ids.leaveType } });
  await db.attendanceRecord.deleteMany({ where: { employeeId: { in: [ids.paid, ids.unpaid] } } });
  await db.employee.deleteMany({ where: { id: { in: [ids.paid, ids.unpaid] } } });
  await db.deductionRule.deleteMany({ where: { effectiveFrom: D('2099-01-01') } });
  const users = await db.user.findMany({ where: { authUserId: { in: authIds } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { actorId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
  await deleteAuthUsers(authIds);
  await closeDeps(deps);
});

describe('payroll', () => {
  it('sets a rate in pesos and computes the period from attendance and approved leave', async () => {
    await request(app).put(`/v1/payroll/rates/${ids.paid}`).set(as(tok.hr!)).send({ dailyRate: '800.00', effectiveFrom: '2027-01-01' }).expect(200);
    const created = await request(app).post('/v1/payroll/runs').set(as(tok.hr!)).send({ date: '2027-04-10' }).expect(201);
    runIds.push(created.body.id);
    expect(created.body.number).toBe('PR-2027-04-A');
    await request(app).post('/v1/payroll/runs').set(as(tok.hr!)).send({ date: '2027-04-02' }).expect(409); // same period

    const { body: run } = await request(app).get(`/v1/payroll/runs/${created.body.id}`).set(as(tok.hr!)).expect(200);
    const slip = run.payslips.find((s: { employeeId: string }) => s.employeeId === ids.paid);
    // ₱2,400 basic + ₱800 leave = ₱3,200 gross; monthly ₱6,400 → SSS MSC ₱6,500, PhilHealth floor, Pag-IBIG 2%.
    expect(slip).toMatchObject({ workedMinutes: 1440, paidLeaveDays: 1, basicCentavos: 240000, leavePayCentavos: 80000, grossCentavos: 320000, sssCentavos: 16250, philhealthCentavos: 12500, pagibigCentavos: 6400, taxCentavos: 0, netCentavos: 284850 });
    expect(run.missingRates.some((e: { id: string }) => e.id === ids.unpaid)).toBe(true);
    expect(await deps.db.auditLog.count({ where: { entityId: created.body.id, action: 'payroll.run.create' } })).toBe(1);
  });

  it('goes draft → submitted → approved → locked; only then issues payslip PDFs', async () => {
    const id = runIds[0]!;
    await request(app).get(`/v1/payroll/runs/${id}/payslips/${ids.paid}.pdf`).set(as(tok.hr!)).expect(409); // not approved yet
    await request(app).post(`/v1/payroll/runs/${id}/submit`).set(as(tok.hr!)).expect(200);
    await request(app).post(`/v1/payroll/runs/${id}/compute`).set(as(tok.hr!)).expect(409); // frozen once submitted
    await request(app).post(`/v1/payroll/runs/${id}/decision`).set(as(tok.hr!)).send({ decision: 'APPROVED' }).expect(403); // HR cannot approve

    const inbox = await request(app).get('/v1/approvals').set(as(tok.admin!)).expect(200);
    expect(inbox.body.some((i: { kind: string; id: string }) => i.kind === 'payroll' && i.id === id)).toBe(true);

    await request(app).post(`/v1/payroll/runs/${id}/decision`).set(as(tok.admin!)).send({ decision: 'APPROVED' }).expect(200);
    const pdf = await request(app).get(`/v1/payroll/runs/${id}/payslips/${ids.paid}.pdf`).set(as(tok.hr!)).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); }).expect(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');

    await request(app).post(`/v1/payroll/runs/${id}/lock`).set(as(tok.hr!)).expect(200);
    await request(app).post(`/v1/payroll/runs/${id}/lock`).set(as(tok.hr!)).expect(409);
  });

  it('the submitter cannot approve their own run; a decline sends it back to draft', async () => {
    const created = await request(app).post('/v1/payroll/runs').set(as(tok.admin!)).send({ date: '2027-04-20' }).expect(201);
    runIds.push(created.body.id);
    await request(app).post(`/v1/payroll/runs/${created.body.id}/submit`).set(as(tok.admin!)).expect(409); // nobody worked in this period: no payslips
    await deps.db.attendanceRecord.create({ data: { employeeId: ids.paid, workDate: D('2027-04-19'), status: 'PRESENT', workedMinutes: 480 } });
    await request(app).post(`/v1/payroll/runs/${created.body.id}/compute`).set(as(tok.admin!)).expect(200);
    await request(app).post(`/v1/payroll/runs/${created.body.id}/submit`).set(as(tok.admin!)).expect(200);
    await request(app).post(`/v1/payroll/runs/${created.body.id}/decision`).set(as(tok.admin!)).send({ decision: 'APPROVED' }).expect(403);
    await request(app).post(`/v1/payroll/runs/${created.body.id}/decision`).set(as(tok.owner!)).send({ decision: 'REJECTED', note: 'Check Paid’s hours' }).expect(200);
    const run = await deps.db.payrollRun.findUniqueOrThrow({ where: { id: created.body.id } });
    expect(run).toMatchObject({ status: 'DRAFT', decisionNote: 'Check Paid’s hours' });
  });

  it('deduction rules are validated config, dated, audited and payroll-only', async () => {
    await request(app).put('/v1/payroll/deductions/sss').set(as(tok.hr!)).send({ effectiveFrom: '2099-01-01', config: { rate: 2 } }).expect(400);
    await request(app).put('/v1/payroll/deductions/sss').set(as(tok.hr!)).send({ effectiveFrom: '2099-01-01', config: { rate: 0.05, mscMin: 500000, mscMax: 3500000, mscStep: 50000 } }).expect(200);
    await request(app).put('/v1/payroll/deductions/unknown').set(as(tok.hr!)).send({ effectiveFrom: '2099-01-01', config: {} }).expect(400);
    expect(await deps.db.auditLog.count({ where: { action: 'payroll.deduction.set', entityId: 'sss:2099-01-01' } })).toBe(1);
    await request(app).get('/v1/payroll/rates').set(as(tok.shop!)).expect(403);
    await request(app).get('/v1/payroll/runs').set(as(tok.shop!)).expect(403);
  });
});
