import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app.ts';
import { closeDeps, type Deps } from '../../apps/api/src/lib/deps.ts';
import { testDeps } from './helpers.ts';
import { deleteAuthUsers, signedInUser } from './supabase.ts';

// Quotation sign-off and the approvals inbox. Needs the roles re-seeded (`pnpm db:seed`) for the new permissions.
const tag = `it${Date.now()}`;
const as = (t: string) => ({ Authorization: `Bearer ${t}` });
let deps: Deps;
let app: ReturnType<typeof createApp>;
const authIds: string[] = [];
const tok: Record<string, string> = {};
const quoteIds: string[] = [];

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

async function newQuote(n: number) {
  const q = await deps.db.quotation.create({ data: { number: `Q-${tag}-${n}`, name: `Signoff ${tag}`, email: `signoff-${tag}@test.greenscape.local`, phone: '0917 000 0000', services: ['landscaping'], details: 'Sign-off test', status: 'SITE_VISIT' } });
  quoteIds.push(q.id);
  return q.id;
}

beforeAll(async () => {
  deps = await testDeps();
  app = createApp(deps);
  tok.sender = await withRoles('sender', ['ecommerce_manager']);
  tok.approver = await withRoles('approver', ['admin']);
  tok.hr = await withRoles('hr', ['hr_manager']);
  tok.content = await withRoles('content', ['content_manager']);
});
afterAll(async () => {
  await deps.db.quotationNote.deleteMany({ where: { quotationId: { in: quoteIds } } });
  await deps.db.quotation.deleteMany({ where: { id: { in: quoteIds } } });
  const users = await deps.db.user.findMany({ where: { authUserId: { in: authIds } }, select: { id: true } });
  await deps.db.auditLog.deleteMany({ where: { actorId: { in: users.map((u) => u.id) } } });
  await deps.db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
  await deleteAuthUsers(authIds);
  await closeDeps(deps);
});

describe('quotation sign-off', () => {
  it('the sender cannot approve their own; another approver can, once', async () => {
    const id = await newQuote(1);
    await request(app).patch(`/v1/quotations/${id}`).set(as(tok.sender!)).send({ status: 'AWAITING_SIGNOFF' }).expect(200);
    await request(app).patch(`/v1/quotations/${id}`).set(as(tok.sender!)).send({ status: 'QUOTED' }).expect(409); // no skipping sign-off
    await request(app).post(`/v1/quotations/${id}/signoff`).set(as(tok.sender!)).send({ decision: 'APPROVED' }).expect(403);
    await request(app).post(`/v1/quotations/${id}/signoff`).set(as(tok.hr!)).send({ decision: 'APPROVED' }).expect(403); // no quotations.approve

    const res = await request(app).post(`/v1/quotations/${id}/signoff`).set(as(tok.approver!)).send({ decision: 'APPROVED' }).expect(200);
    expect(res.body.status).toBe('QUOTED');
    expect((await deps.db.quotation.findUniqueOrThrow({ where: { id } })).status).toBe('QUOTED');
    expect(await deps.db.auditLog.count({ where: { action: 'quotation.signoff.approved', entityId: id } })).toBe(1);
    await request(app).post(`/v1/quotations/${id}/signoff`).set(as(tok.approver!)).send({ decision: 'REJECTED' }).expect(409);
  });

  it('declining returns it to the site visit and keeps the reason as a note', async () => {
    const id = await newQuote(2);
    await request(app).patch(`/v1/quotations/${id}`).set(as(tok.sender!)).send({ status: 'AWAITING_SIGNOFF' }).expect(200);
    await request(app).post(`/v1/quotations/${id}/signoff`).set(as(tok.approver!)).send({ decision: 'REJECTED', note: 'Price too low' }).expect(200);
    expect((await deps.db.quotation.findUniqueOrThrow({ where: { id } })).status).toBe('SITE_VISIT');
    expect((await deps.db.quotationNote.findFirstOrThrow({ where: { quotationId: id } })).body).toContain('Price too low');
  });
});

describe('approvals inbox', () => {
  it('lists only what the caller may decide', async () => {
    const id = await newQuote(3);
    await request(app).patch(`/v1/quotations/${id}`).set(as(tok.sender!)).send({ status: 'AWAITING_SIGNOFF' }).expect(200);
    const mine = (t: string) => request(app).get('/v1/approvals').set(as(t)).expect(200).then((r) => r.body as { kind: string; id: string }[]);

    expect((await mine(tok.approver!)).some((i) => i.kind === 'quotation' && i.id === id)).toBe(true);
    expect((await mine(tok.hr!)).some((i) => i.kind === 'quotation')).toBe(false);
    await request(app).get('/v1/approvals').set(as(tok.content!)).expect(403);

    const overview = await request(app).get('/v1/admin/overview').set(as(tok.approver!)).expect(200);
    expect(overview.body.signoff.pending).toBeGreaterThanOrEqual(1);
  });
});
