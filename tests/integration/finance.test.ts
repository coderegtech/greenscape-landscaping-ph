import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app.ts';
import { closeDeps, type Deps } from '../../apps/api/src/lib/deps.ts';
import { testDeps } from './helpers.ts';
import { deleteAuthUsers, signedInUser } from './supabase.ts';

// Works in 2098 so real data never mixes into the totals; cleans up its own rows.
const tag = `it${Date.now()}`;
const as = (t: string) => ({ Authorization: `Bearer ${t}` });
const D = (s: string) => new Date(`${s}T00:00:00Z`);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAwS2OUAAAAABJRU5ErkJggg==', 'base64');
let deps: Deps;
let app: ReturnType<typeof createApp>;
const authIds: string[] = [];
const tok: Record<string, string> = {};
let employeeId = '';
let runId = '';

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
async function receipt(token: string) {
  const slot = await request(app).post('/v1/finance/receipts').set(as(token)).send({ contentType: 'image/png', size: PNG.length }).expect(201);
  const put = await fetch(slot.body.uploadUrl, { method: 'PUT', headers: { 'content-type': 'image/png', 'x-upsert': 'false' }, body: new Uint8Array(PNG) });
  expect(put.ok).toBe(true);
  return slot.body.id as string;
}
const entry = (over: Record<string, unknown> = {}) => ({ kind: 'EXPENSE', date: '2098-03-10', category: 'Fuel and transport', description: `Diesel ${tag}`, amount: '1,250.50', ...over });

beforeAll(async () => {
  deps = await testDeps();
  app = createApp(deps);
  tok.admin = await withRoles('admin', ['admin']);
  tok.hr = await withRoles('hr', ['hr_manager']);
  const db = deps.db;
  await db.financeEntry.deleteMany({ where: { date: { gte: D('2098-01-01'), lt: D('2099-01-01') } } });
  await db.payrollRun.deleteMany({ where: { periodStart: D('2098-03-01') } });
  employeeId = (await db.employee.create({ data: { employeeNo: `FIN-${tag}`, firstName: 'Fin', lastName: tag } })).id;
  runId = (await db.payrollRun.create({ data: { number: `PR-2098-03-A-${tag}`.slice(0, 40), periodStart: D('2098-03-01'), periodEnd: D('2098-03-15'), status: 'APPROVED',
    payslips: { create: { employeeId, employeeName: 'Fin', dailyRateCentavos: 60_000, workedMinutes: 4800, paidLeaveDays: 0, basicCentavos: 600_000, leavePayCentavos: 0, grossCentavos: 600_000, sssCentavos: 0, philhealthCentavos: 0, pagibigCentavos: 0, taxCentavos: 0, netCentavos: 600_000 } } } })).id;
});
afterAll(async () => {
  const db = deps.db;
  const entries = await db.financeEntry.findMany({ where: { date: { gte: D('2098-01-01'), lt: D('2099-01-01') } } });
  await db.financeEntry.deleteMany({ where: { id: { in: entries.map((e) => e.id) } } });
  await db.payrollRun.deleteMany({ where: { id: runId } });
  await db.employee.deleteMany({ where: { id: employeeId } });
  const users = await db.user.findMany({ where: { authUserId: { in: authIds } }, select: { id: true } });
  const media = await db.mediaAsset.findMany({ where: { uploadedById: { in: users.map((u) => u.id) } } });
  await deps.storage.remove('private-docs', media.map((m) => m.path)).catch(() => {});
  await db.mediaAsset.deleteMany({ where: { id: { in: media.map((m) => m.id) } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
  await deleteAuthUsers(authIds);
  await closeDeps(deps);
});

describe('finance', () => {
  it('is for finance permissions only', async () => {
    await request(app).get('/v1/finance/summary?year=2098').set(as(tok.hr!)).expect(403);
    await request(app).post('/v1/finance/entries').set(as(tok.hr!)).send(entry()).expect(403);
  });

  it('creates, edits and deletes an entry with a receipt, auditing each step', async () => {
    const r1 = await receipt(tok.admin!);
    const created = await request(app).post('/v1/finance/entries').set(as(tok.admin!)).send(entry({ receiptId: r1 })).expect(201);
    expect(created.body).toMatchObject({ amountCentavos: 125_050, hasReceipt: true, date: '2098-03-10' });
    const id = created.body.id as string;
    expect((await deps.db.mediaAsset.findUniqueOrThrow({ where: { id: r1 } })).refCount).toBe(1);
    // The same receipt cannot be used twice.
    await request(app).post('/v1/finance/entries').set(as(tok.admin!)).send(entry({ receiptId: r1 })).expect(400);

    const detail = await request(app).get(`/v1/finance/entries/${id}`).set(as(tok.admin!)).expect(200);
    expect(detail.body.receipt.url).toMatch(/^http/);

    const r2 = await receipt(tok.admin!);
    const edited = await request(app).put(`/v1/finance/entries/${id}`).set(as(tok.admin!)).send(entry({ amount: '2000', category: 'Equipment', receiptId: r2 })).expect(200);
    expect(edited.body).toMatchObject({ amountCentavos: 200_000, category: 'Equipment' });
    expect((await deps.db.mediaAsset.findUniqueOrThrow({ where: { id: r1 } })).refCount).toBe(0); // old receipt released
    // Leaving receiptId out keeps the receipt.
    await request(app).put(`/v1/finance/entries/${id}`).set(as(tok.admin!)).send(entry({ amount: '2000', category: 'Equipment' })).expect(200);
    expect((await deps.db.financeEntry.findUniqueOrThrow({ where: { id } })).receiptId).toBe(r2);

    const list = await request(app).get('/v1/finance/entries?month=2098-03&kind=EXPENSE').set(as(tok.admin!)).expect(200);
    expect(list.body.map((e: { id: string }) => e.id)).toContain(id);

    await request(app).delete(`/v1/finance/entries/${id}`).set(as(tok.admin!)).expect(204);
    await request(app).get(`/v1/finance/entries/${id}`).set(as(tok.admin!)).expect(404);
    const actions = (await deps.db.auditLog.findMany({ where: { entityId: id }, select: { action: true } })).map((a) => a.action).sort();
    expect(actions).toEqual(['finance.entry.create', 'finance.entry.delete', 'finance.entry.update', 'finance.entry.update']);
  });

  it('rejects bad input', async () => {
    await request(app).post('/v1/finance/entries').set(as(tok.admin!)).send(entry({ amount: '0' })).expect(400);
    await request(app).post('/v1/finance/entries').set(as(tok.admin!)).send(entry({ category: 'Service' })).expect(400); // an income category on an expense
    await request(app).post('/v1/finance/entries').set(as(tok.admin!)).send(entry({ receiptId: crypto.randomUUID() })).expect(400);
  });

  it('summary counts manual entries and approved payroll by month', async () => {
    await request(app).post('/v1/finance/entries').set(as(tok.admin!)).send(entry({ kind: 'INCOME', category: 'Project payment', amount: '10000', date: '2098-03-20' })).expect(201);
    await request(app).post('/v1/finance/entries').set(as(tok.admin!)).send(entry({ amount: '500', date: '2098-04-02' })).expect(201);
    const s = await request(app).get('/v1/finance/summary?year=2098').set(as(tok.admin!)).expect(200);
    const [mar, apr] = [s.body.months[2], s.body.months[3]];
    expect(mar).toMatchObject({ month: '2098-03', sales: 0, otherIncome: 1_000_000, payroll: 600_000, otherExpenses: 0, net: 400_000, balance: 400_000 });
    expect(apr).toMatchObject({ otherExpenses: 50_000, net: -50_000, balance: 350_000, byCategory: { 'Fuel and transport': 50_000 } });
  });
});
