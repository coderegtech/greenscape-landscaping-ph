// Read at call time by next.config (every page) and proxy.ts (the CMS preview, which only the admin may frame).
const origin = (u: string | undefined) => {
  try {
    return u ? new URL(u).origin : '';
  } catch {
    return '';
  }
};
const dev = process.env.NODE_ENV !== 'production';
const api = origin(process.env.NEXT_PUBLIC_API_URL) || 'http://localhost:4000';
const supabase = origin(process.env.NEXT_PUBLIC_SUPABASE_URL);

// Public pages are prerendered (static/ISR), so a per-request nonce isn't possible: Next's inline RSC payload scripts
// need 'unsafe-inline'. Everything else is locked to this site, the API, Supabase, the YouTube and Google Maps embeds.
export const contentSecurityPolicy = (frameAncestors = "'none'") => [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'", // next/image and Radix set style attributes
  `img-src 'self' data: blob: https://i.ytimg.com ${supabase}`.trim(),
  "font-src 'self'",
  `connect-src 'self' ${api} ${api.replace(/^http/, 'ws')} ${supabase}`.trim(), // ws(s): the realtime socket
  'frame-src https://www.youtube-nocookie.com https://www.google.com',
  "media-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  `frame-ancestors ${frameAncestors}`,
].join('; ');

/** The admin app's origin, the one place the preview may be framed from. */
export const adminOrigin = () => origin(process.env.ADMIN_URL) || 'http://localhost:3001';
