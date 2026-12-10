import { describe, expect, it } from 'vitest';
import { signPreviewToken, verifyPreviewToken } from '../../apps/api/src/lib/site-pages.ts';
import { PAGES, isSafeLink, pageContent, pageSchema, sitePage, withDefaults } from '../../packages/content/src/pages.ts';

const home = sitePage('home')!;
const SECRET = 'unit-preview-secret-123456';
/** The defaults with some fields changed, which is what the editor sends. */
const edited = (changes: Record<string, object>, hidden: string[] = []) => {
  const c = withDefaults(home);
  for (const [k, v] of Object.entries(changes)) c.sections[k] = { ...c.sections[k], ...v };
  return { ...c, hidden };
};
const paths = (input: unknown) => pageSchema(home).safeParse(input).error?.issues.map((i) => i.path.join('.')) ?? [];

describe('section page validation', () => {
  it('accepts every page’s own defaults', () => {
    for (const page of PAGES) expect(pageSchema(page).safeParse(withDefaults(page)).error?.issues ?? [], page.key).toEqual([]);
  });

  it('rejects over-length text, bad links, unknown fields and too many items', () => {
    expect(paths(edited({ hero: { headline: 'x'.repeat(121) } }))).toEqual(['sections.hero.headline']);
    expect(paths(edited({ quote: { cta: { label: 'Go', href: 'javascript:alert(1)' } } }))).toEqual(['sections.quote.cta.href']);
    expect(paths(edited({ hero: { price: 5 } }))).toEqual(['sections.hero']);
    expect(paths(edited({ nope: {} }))).toEqual(['sections']);
    const photos = Array.from({ length: 9 }, () => ({ image: { url: 'https://example.com/a.jpg' } }));
    expect(paths(edited({ hero: { photos } }))).toEqual(['sections.hero.photos']);
    expect(paths(edited({}, ['hero']))).toEqual(['hidden.0']);
  });

  it('allows only safe links', () => {
    for (const ok of ['/about', '#book', 'https://a.example', 'mailto:a@b.example', 'tel:+63917']) expect(isSafeLink(ok), ok).toBe(true);
    for (const bad of ['javascript:1', 'data:text/html,x', '//evil.example', '/\\evil.example', '/\t/evil.example', 'http://a.example']) expect(isSafeLink(bad), bad).toBe(false);
  });

  it('keeps only the reference for library photos', () => {
    const parsed = pageSchema(home).parse(edited({ hero: { photos: [{ image: { assetId: '3f8b1d2e-0000-4000-8000-000000000000', url: 'https://example.com/a.jpg', width: 10 } }] } }));
    expect((parsed.sections as { hero: { photos: unknown[] } }).hero.photos[0]).toEqual({ image: { assetId: '3f8b1d2e-0000-4000-8000-000000000000' } });
  });
});

describe('withDefaults', () => {
  it('stored values win, gaps fall back, unknown things are dropped', () => {
    const c = withDefaults(home, { sections: { hero: { headline: 'New', subheadline: '', junk: 1 }, ghost: {} }, order: ['quote', 'ghost', 'quote'], hidden: ['hero', 'gallery'] });
    expect(c.sections.hero).toMatchObject({ headline: 'New', subheadline: '' });
    expect(c.sections.hero).not.toHaveProperty('junk');
    expect(c.sections).not.toHaveProperty('ghost');
    expect(c.hidden).toEqual(['gallery']);
    expect(c.order).toHaveLength(home.sections.length);
    expect(c.order.filter((k) => k === 'quote')).toHaveLength(1);
  });

  it('ignores order on a page that cannot be reordered', () => {
    expect(withDefaults(sitePage('contact')!, { order: ['form', 'header'] }).order).toEqual(['header', 'details', 'form']);
  });

  it('reads a record from the earlier editor: same words, absent sections hidden', () => {
    const c = pageContent(home, { title: 'x', sections: [{ type: 'gallery', heading: 'Photos', limit: 4 }, { type: 'hero', slides: [{ headline: 'Hi', image: { url: 'https://example.com/a.jpg', alt: 'a' } }] }] }, { title: 'T' });
    expect(c.sections.hero).toMatchObject({ headline: 'Hi', subheadline: '' });
    expect(c.sections.gallery).toEqual({ heading: 'Photos', limit: 4 });
    expect(c.order.slice(0, 2)).toEqual(['gallery', 'services']);
    expect(c.hidden).toContain('services');
    expect(c.hidden).not.toContain('gallery');
    expect(c.seo.title).toBe('T');
    expect(pageSchema(home).safeParse(c).success).toBe(true);
  });
});

describe('preview token', () => {
  const now = Date.UTC(2026, 0, 1);
  it('is valid for an hour and not after', () => {
    const token = signPreviewToken(SECRET, now);
    expect(verifyPreviewToken(token, SECRET, now + 59 * 60_000)).toBe(true);
    expect(verifyPreviewToken(token, SECRET, now + 61 * 60_000)).toBe(false);
  });
  it('rejects tampering, another secret and no secret', () => {
    const token = signPreviewToken(SECRET, now);
    const [exp, sig] = token.split('.');
    expect(verifyPreviewToken(`${Number(exp) + 999}.${sig}`, SECRET, now)).toBe(false);
    expect(verifyPreviewToken(`${exp}.${sig!.slice(0, -2)}AA`, SECRET, now)).toBe(false);
    expect(verifyPreviewToken(token, 'another-secret-value-1234', now)).toBe(false);
    expect(verifyPreviewToken(token, undefined, now)).toBe(false);
  });
});
