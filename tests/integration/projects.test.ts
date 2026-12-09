import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app.ts';
import { closeDeps, type Deps } from '../../apps/api/src/lib/deps.ts';
import { testDeps } from './helpers.ts';
import { deleteAuthUsers, signedInUser } from './supabase.ts';

const tag = `it${Date.now()}`;
const as = (t: string) => ({ Authorization: `Bearer ${t}` });
let deps: Deps;
let app: ReturnType<typeof createApp>;
const authIds: string[] = [];
const tok: Record<string, string> = {};
const employeeIds: string[] = [];
let quoteId = '';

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
  tok.manager = await withRoles('pm', ['ecommerce_manager']);
  tok.hr = await withRoles('hr', ['hr_manager']);
  tok.content = await withRoles('content', ['content_manager']);
  for (const [i, status] of (['ACTIVE', 'RESIGNED'] as const).entries()) {
    const e = await deps.db.employee.create({ data: { employeeNo: `P-${tag}-${i}`, firstName: 'Crew', lastName: `${tag}-${i}`, employmentStatus: status } });
    employeeIds.push(e.id);
  }
  quoteId = (await deps.db.quotation.create({ data: { number: `Q-${tag}`, name: `Client ${tag}`, email: `p-${tag}@test.greenscape.local`, phone: '0917 000 0000', services: ['landscaping'], projectLocation: 'Bancao-Bancao', details: 'Project test', status: 'QUOTED' } })).id;
});
afterAll(async () => {
  const projects = await deps.db.project.findMany({ where: { OR: [{ quotationId: quoteId }, { clientName: { contains: tag } }] }, select: { id: true } });
  await deps.db.project.deleteMany({ where: { id: { in: projects.map((p) => p.id) } } });
  await deps.db.quotation.deleteMany({ where: { id: quoteId } });
  await deps.db.employee.deleteMany({ where: { id: { in: employeeIds } } });
  const users = await deps.db.user.findMany({ where: { authUserId: { in: authIds } }, select: { id: true } });
  await deps.db.auditLog.deleteMany({ where: { actorId: { in: users.map((u) => u.id) } } });
  await deps.db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
  await deleteAuthUsers(authIds);
  await closeDeps(deps);
});

const body = (over: Record<string, unknown> = {}) => ({ name: `Garden ${tag}`, clientName: `Client ${tag}`, siteAddress: 'San Pedro, Puerto Princesa', startDate: '2026-12-01', endDate: '2026-12-20', budget: '150,000.50', crew: [employeeIds[0]], ...over });

describe('projects', () => {
  it('creates, edits and audits a project; money is centavos', async () => {
    const created = await request(app).post('/v1/projects').set(as(tok.manager!)).send(body()).expect(201);
    expect(created.body).toMatchObject({ budgetCentavos: 15_000_050, actualCentavos: 0, status: 'PLANNED' });
    expect(created.body.number).toMatch(/^PRJ-\d{4}-\d{6}$/);
    expect(created.body.crew).toHaveLength(1);

    const updated = await request(app).put(`/v1/projects/${created.body.id}`).set(as(tok.manager!)).send(body({ status: 'ACTIVE', actual: '20000', crew: [] })).expect(200);
    expect(updated.body).toMatchObject({ status: 'ACTIVE', actualCentavos: 2_000_000, crew: [] });
    expect(await deps.db.auditLog.count({ where: { entityType: 'Project', entityId: created.body.id } })).toBe(2);

    // HR can read (for workload) but not change; content staff cannot see projects at all.
    await request(app).get(`/v1/projects/${created.body.id}`).set(as(tok.hr!)).expect(200);
    await request(app).put(`/v1/projects/${created.body.id}`).set(as(tok.hr!)).send(body()).expect(403);
    await request(app).get('/v1/projects').set(as(tok.content!)).expect(403);
  });

  it('refuses inactive crew and an end before the start', async () => {
    await request(app).post('/v1/projects').set(as(tok.manager!)).send(body({ crew: [employeeIds[1]] })).expect(400);
    await request(app).post('/v1/projects').set(as(tok.manager!)).send(body({ endDate: '2026-11-01' })).expect(400);
  });

  it('turns an accepted quotation into exactly one project', async () => {
    await request(app).post('/v1/projects/from-quotation').set(as(tok.manager!)).send({ quotationId: quoteId }).expect(409); // not accepted yet
    await deps.db.quotation.update({ where: { id: quoteId }, data: { status: 'WON' } });
    const p = await request(app).post('/v1/projects/from-quotation').set(as(tok.manager!)).send({ quotationId: quoteId }).expect(201);
    expect(p.body).toMatchObject({ clientName: `Client ${tag}`, siteAddress: 'Bancao-Bancao', quotation: { id: quoteId } });
    await request(app).post('/v1/projects/from-quotation').set(as(tok.manager!)).send({ quotationId: quoteId }).expect(409);
  });
});
