import { NextRequest } from '../../apps/web/node_modules/next/server.js';
import { describe, expect, it } from 'vitest';
import config from '../../apps/web/next.config.ts';
import { proxy } from '../../apps/web/proxy.ts';

const token = `1893456000.${'a'.repeat(43)}`;
const get = (path: string) => proxy(new NextRequest(`http://localhost:3000${path}`, { headers: { 'x-cms-preview': 'forged' } }));

describe('draft preview framing', () => {
  it('nobody may frame the site outside a preview request', async () => {
    const rules = await config.headers!();
    const framing = rules.find((r) => r.missing)!;
    expect(framing.missing).toEqual([{ type: 'query', key: 'cmsPreview' }]);
    expect(framing.headers).toContainEqual({ key: 'X-Frame-Options', value: 'DENY' });
    expect(framing.headers[0]!.value).toContain("frame-ancestors 'none'");
  });

  it('serves the draft route, uncached, framed by the admin only, with the token from the query', async () => {
    const res = await get(`/about?cmsPreview=${token}&cmsFocus=hero`);
    expect(res.headers.get('x-middleware-rewrite')).toContain('/cms-preview/about');
    expect(res.headers.get('x-middleware-request-x-cms-preview')).toBe(token);
    expect(res.headers.get('content-security-policy')).toContain(`frame-ancestors ${new URL(process.env.ADMIN_URL ?? 'http://localhost:3001').origin}`);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(res.headers.get('x-robots-tag')).toContain('noindex');
  });

  it('drops a forged header and a malformed token', async () => {
    const res = await get('/?cmsPreview=nonsense');
    expect(res.headers.get('x-middleware-request-x-cms-preview')).toBeNull();
  });

  it('keeps the preview route private and the parameter useless elsewhere', async () => {
    expect((await get('/cms-preview/home')).status).toBe(404);
    const res = await get(`/shop?cmsPreview=${token}`);
    expect(res.headers.get('location')).toBe('http://localhost:3000/shop');
  });
});
