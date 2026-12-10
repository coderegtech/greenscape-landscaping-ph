// Server side of the section pages (@greenscape/content pages.ts): preview tokens and media references.
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { PageContent, PageMedia } from '@greenscape/content';
import { BUCKETS } from '@greenscape/storage';
import type { Deps } from './deps.ts';
import { AppError } from './errors.ts';

const TTL_SEC = 3600;
// The "cms-preview." prefix keeps these apart from the path-bound preview links of the other content types.
const mac = (exp: number, secret: string) => createHmac('sha256', secret).update(`cms-preview.${exp}`).digest();

export function signPreviewToken(secret: string, now = Date.now()) {
  const exp = Math.floor(now / 1000) + TTL_SEC;
  return `${exp}.${mac(exp, secret).toString('base64url')}`;
}

export function verifyPreviewToken(token: string, secret: string | undefined, now = Date.now()) {
  const [, expRaw, sig] = /^(\d{1,16})\.([A-Za-z0-9_-]{43})$/.exec(token) ?? [];
  const exp = Number(expRaw);
  if (!secret || !sig || exp < now / 1000) return false;
  const given = Buffer.from(sig, 'base64url');
  const expected = mac(exp, secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Every `{ assetId }` reference in the content, with the path an editor's form would use for it. */
function refs(value: unknown, path = '', out: { ref: PageMedia; path: string }[] = []) {
  if (!value || typeof value !== 'object') return out;
  if ('assetId' in value && typeof value.assetId === 'string') out.push({ ref: value as PageMedia, path });
  else for (const [k, v] of Object.entries(value)) refs(v, path ? `${path}.${k}` : k, out);
  return out;
}

const assetsFor = ({ db }: Pick<Deps, 'db'>, ids: string[]) => db.mediaAsset.findMany({ where: { id: { in: ids }, bucket: BUCKETS.publicMedia.id, width: { not: null } } });

export async function assertAssets(deps: Pick<Deps, 'db'>, content: unknown) {
  const found = refs(content);
  if (!found.length) return;
  const known = new Set((await assetsFor(deps, found.map((f) => f.ref.assetId!))).map((a) => a.id));
  const missing = found.filter((f) => !known.has(f.ref.assetId!));
  if (missing.length) throw new AppError(400, 'VALIDATION_ERROR', 'Some fields need attention', missing.map((m) => ({ path: m.path, message: 'That photo is no longer in the media library' })));
}

/** Fills in each library photo's address and size (on a copy; the stored record keeps only the reference). */
export async function resolveMedia<T extends PageContent>(deps: Pick<Deps, 'db' | 'storage'>, content: T): Promise<T> {
  const copy = structuredClone(content);
  const found = refs(copy);
  if (!found.length) return copy;
  const assets = new Map((await assetsFor(deps, found.map((f) => f.ref.assetId!))).map((a) => [a.id, a]));
  for (const { ref } of found) {
    const a = assets.get(ref.assetId!);
    if (!a) continue;
    Object.assign(ref, { url: deps.storage.publicUrl(a.path), alt: ref.alt || a.alt || 'Greenscape photograph', width: a.width ?? undefined, height: a.height ?? undefined, blurDataUrl: a.blurDataUrl ?? undefined });
  }
  return copy;
}
