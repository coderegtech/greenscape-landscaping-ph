import { refreshSession } from '@greenscape/auth/next';
import { NextResponse, type NextRequest } from 'next/server';
import { adminOrigin, contentSecurityPolicy } from './lib/csp';
import { LEGACY_PRODUCT_PATHS, LEGACY_STORY_PATHS } from './lib/legacy-redirects';

const PROTECTED = ['/account', '/messages', '/checkout'];
const EMPLOYEE_URL = process.env.EMPLOYEE_URL ?? 'http://localhost:3002';
const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

/** Old story and product links carried Firestore ids (`story.html?id=…`, `product-detail?id=…`): resolve to the new slug. */
async function legacyById(request: NextRequest, lookup: string, base: string) {
  const id = request.nextUrl.searchParams.get('id');
  let to = base;
  if (id && /^[\w-]{6,40}$/.test(id)) {
    try {
      const res = await fetch(`${API}${lookup}/${id}`, { signal: AbortSignal.timeout(3000) });
      if (res.ok) to = `${base}/${(await res.json()).slug}`;
    } catch {
      /* API down: fall back to the index rather than an error */
    }
  }
  return NextResponse.redirect(new URL(to, request.url), 301);
}

// Section pages the admin editor can preview (@greenscape/content pages.ts).
const SECTION_PAGES: Record<string, string> = { '/': 'home', '/about': 'about', '/contact': 'contact' };

/**
 * `?cmsPreview=<token>` shows the saved draft, from a separate always-dynamic route so the public pages stay static.
 * Only the token's shape is checked here; the API verifies it.
 */
function cmsPreview(request: NextRequest, token: string, key: string) {
  const headers = new Headers(request.headers);
  headers.delete('x-cms-preview');
  if (/^\d{1,16}\.[A-Za-z0-9_-]{43}$/.test(token)) headers.set('x-cms-preview', token);
  const url = request.nextUrl.clone();
  url.pathname = `/cms-preview/${key}`;
  const response = NextResponse.rewrite(url, { request: { headers } });
  response.headers.set('Content-Security-Policy', contentSecurityPolicy(adminOrigin()));
  response.headers.set('Cache-Control', 'private, no-store');
  response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  return response;
}

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  // The preview route is reachable only through the rewrite below.
  if (pathname.startsWith('/cms-preview')) return new NextResponse('Not found', { status: 404 });
  const token = request.nextUrl.searchParams.get('cmsPreview');
  if (token !== null) {
    if (SECTION_PAGES[pathname]) return cmsPreview(request, token, SECTION_PAGES[pathname]);
    // Elsewhere the parameter would only switch the framing headers off.
    const clean = request.nextUrl.clone();
    clean.searchParams.delete('cmsPreview');
    return NextResponse.redirect(clean);
  }
  if (LEGACY_STORY_PATHS.has(pathname)) return legacyById(request, '/v1/cms/articles/legacy', '/stories');
  if (LEGACY_PRODUCT_PATHS.has(pathname)) return legacyById(request, '/v1/shop/legacy', '/shop');
  // The staff page moved to its own portal (separate sign-in, host-only session).
  if (pathname === '/staff' || pathname.startsWith('/staff/')) return NextResponse.redirect(new URL('/', EMPLOYEE_URL), 308);

  const isProtected = PROTECTED.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  const { response, user } = await refreshSession(request);
  if (!user && isProtected) {
    const login = new URL('/auth/login', request.url);
    login.searchParams.set('next', pathname + search);
    return NextResponse.redirect(login);
  }
  return response;
}

export const config = {
  // Skip static assets and images; run on pages and route handlers.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif)$).*)'],
};
