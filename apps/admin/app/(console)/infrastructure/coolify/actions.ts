'use server';
// "Refresh now": asks the API to poll Coolify. The API checks system.monitor and talks to Coolify; the browser never does.
import { api, attempt } from '@greenscape/auth/api';
import { CoolifyOverview } from '@greenscape/validation';

export async function refreshCoolify() {
  return attempt(async () => (await api('/v1/admin/coolify/overview?refresh=1', CoolifyOverview, { signal: AbortSignal.timeout(30_000) })).connection);
}
