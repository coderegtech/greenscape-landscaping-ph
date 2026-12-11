import 'server-only';
import { ApiError, api } from '@greenscape/auth/api';
import { MeResponse } from '@greenscape/validation';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';

/**
 * The signed-in developer, resolved by the API. Returns null without `system.monitor` (the developer and super admin roles, enforced
 * by the API on every route this app calls). Cached per request.
 */
export const getDeveloper = cache(async () => {
  try {
    const me = await api('/v1/auth/me', MeResponse);
    if (me.passwordChangeRequired) redirect('/password');
    if (me.passwordSignInRequired) redirect('/login?error=password');
    if (me.mfaRequired) redirect(`/mfa?next=${encodeURIComponent((await headers()).get('x-pathname') ?? '/')}`); // staff permissions are withheld until MFA
    if (!me.permissions.includes('system.monitor')) return null;
    // The console always needs the authenticator step (the API enforces it too).
    if (me.aal !== 'aal2') redirect(`/mfa?next=${encodeURIComponent((await headers()).get('x-pathname') ?? '/')}`);
    return me;
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) redirect('/login');
    if (err instanceof ApiError && err.status === 403) return null; // suspended
    throw err;
  }
});
