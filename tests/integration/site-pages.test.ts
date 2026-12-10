import { collections } from '@greenscape/content';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app.ts';
import { closeDeps, type Deps } from '../../apps/api/src/lib/deps.ts';
import { startScheduler } from '../../apps/api/src/lib/publisher.ts';
import { testDeps } from './helpers.ts';
import { deleteAuthUsers, signedInUser } from './supabase.ts';

const tag = `sp${Date.now()}`;
const KEY = 'about'; // the record is put back afterwards
const where = { slug: KEY, locale: 'en' };

let deps: Deps;
let app: ReturnType<typeof createApp>;
let editor = '';
let original: Record<string, unknown> | null = null;
const authIds: string[] = [];
const as = () => ({ Authorization: `Bearer ${editor}` });
const pages = () => deps.mongo.db.collection(collections.pages);

const admin = () => request(app).get(`/v1/cms-admin/pages/${KEY}`).set(as()).expect(200).then((r) => r.body);
const live = () => request(app).get(`/v1/cms/pages/${KEY}`).expect(200).then((r) => r.body.content.sections.hero.headline as string);
const save = (content: unknown, revision: number) => request(app).put(`/v1/cms-admin/pages/${KEY}`).set(as()).send({ body: content, revision });
const publish = (at?: string) => request(app).post(`/v1/cms-admin/pages/${KEY}/publish`).set(as()).send(at ? { at } : {}).expect(200);
const headline = (content: any, value: string) => ({ ...content, sections: { ...content.sections, hero: { ...content.sections.hero, headline: value } } }); // eslint-disable-line @typescript-eslint/no-explicit-any

beforeAll(async () => {
  deps = await testDeps({ PREVIEW_SECRET: 'integration-preview-secret-123', REVALIDATE_SECRET: '' });
  app = createApp(deps);
  const u = await signedInUser(`site-${tag}`);
  authIds.push(u.authUserId);
  await request(app).get('/v1/auth/me').set({ Authorization: `Bearer ${u.token}` });
  const user = await deps.db.user.findUniqueOrThrow({ where: { authUserId: u.authUserId } });
  const role = await deps.db.role.findUniqueOrThrow({ where: { key: 'content_manager' } });
  await deps.db.userRole.create({ data: { userId: user.id, roleId: role.id } });
  await deps.cache.invalidateTags([`authz:user:${user.id}`]);
  editor = u.token;
  original = await pages().findOne(where);
});
afterAll(async () => {
  if (original) await pages().replaceOne(where, original, { upsert: true });
  else await pages().deleteOne(where);
  await deps.cache.invalidateTags(['cms:pages', `cms:pages:${KEY}`]);
  const users = await deps.db.user.findMany({ where: { email: { contains: tag } }, select: { id: true } });
  await deps.mongo.db.collection(collections.pageRevisions).deleteMany({ createdBy: { $in: users.map((u) => u.id) } });
  await deps.db.auditLog.deleteMany({ where: { actorId: { in: users.map((u) => u.id) } } });
  await deps.db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
  await deleteAuthUsers(authIds);
  await closeDeps(deps);
});

describe('section pages', () => {
  it('draft → publish → restore → roll back', async () => {
    const before = await live();
    const doc = await admin();
    const saved = await save(headline(doc.draft, `One ${tag}`), doc.revision).expect(200);
    expect(await live()).toBe(before); // saving changes nothing for visitors
    await save(headline(doc.draft, 'stale'), doc.revision).expect(409);

    const { token } = (await request(app).post('/v1/cms-admin/preview-token').set(as()).send({}).expect(200)).body;
    const preview = await request(app).get(`/v1/cms/pages/${KEY}`).set('x-cms-preview', token).expect(200);
    expect(preview.body.content.sections.hero.headline).toBe(`One ${tag}`);
    expect(preview.headers['cache-control']).toContain('no-store');
    await request(app).get(`/v1/cms/pages/${KEY}`).set('x-cms-preview', `${token.slice(0, -3)}AAA`).expect(401);

    await publish();
    expect(await live()).toBe(`One ${tag}`);
    const first = (await admin()).revision;

    await save(headline(saved.body.draft, `Two ${tag}`), first).expect(200);
    await publish();
    expect(await live()).toBe(`Two ${tag}`);

    await request(app).post(`/v1/cms-admin/pages/${KEY}/rollback-published`).set(as()).send({ revision: first }).expect(200);
    expect(await live()).toBe(`One ${tag}`);
    expect((await admin()).draft.sections.hero.headline).toBe(`Two ${tag}`); // the draft is left alone
  });

  it('a scheduled publish goes live with what was approved, not later edits', async () => {
    const doc = await admin();
    await save(headline(doc.draft, `Approved ${tag}`), doc.revision).expect(200);
    await publish(new Date(Date.now() + 3600_000).toISOString());
    const next = await admin();
    await save(headline(next.draft, `Later ${tag}`), next.revision).expect(200);
    await pages().updateOne(where, { $set: { publishAt: new Date(Date.now() - 1000) } });
    const sched = startScheduler(deps, 3_600_000);
    await sched.tick();
    sched.stop();
    expect(await live()).toBe(`Approved ${tag}`);
  });

  it('refuses invalid content, missing photos and taking the page down', async () => {
    const doc = await admin();
    const res = await save(headline(doc.draft, 'x'.repeat(200)), doc.revision).expect(400);
    expect(res.body.error.details[0].path).toBe('sections.hero.headline');
    const gone = { ...doc.draft, sections: { ...doc.draft.sections, hero: { ...doc.draft.sections.hero, image: { assetId: '3f8b1d2e-0000-4000-8000-000000000000' } } } };
    await save(gone, doc.revision).expect(400);
    await request(app).post(`/v1/cms-admin/pages/${KEY}/unpublish`).set(as()).send({}).expect(403);
  });
});
