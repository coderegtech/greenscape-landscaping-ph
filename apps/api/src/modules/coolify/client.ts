// The only code that talks to Coolify. GET only, and only the paths listed here: some Coolify GET routes act
// (/deploy, /…/start|stop|restart) and others return secrets (/envs, /security/keys, /servers/{id}/registries).
// Errors carry a fixed message: never the token, the URL path or Coolify's response body.

const ID = '[A-Za-z0-9_-]{1,64}';
const ALLOWED = [
  '/version', '/servers', '/projects', '/applications', '/databases', '/services', '/deployments',
  '/projects/:id/environments', '/servers/:id/resources', '/deployments/:id', '/deployments/applications/:id',
  '/applications/:id/logs', '/databases/:id/logs', '/services/:id/logs',
  '/services/:id/applications/:id/logs', '/services/:id/databases/:id/logs',
].map((p) => new RegExp(`^${p.replaceAll(':id', ID)}$`));

export const allowedPath = (path: string) => ALLOWED.some((r) => r.test(path));

const MESSAGES = {
  auth: 'Coolify rejected the API token.',
  forbidden: 'The API token is not allowed to read this.',
  not_found: 'Coolify has no such resource.',
  bad_request: 'Coolify could not do this for the resource (it may not be running).',
  rate_limited: 'Coolify is rate limiting this monitor. It will retry shortly.',
  timeout: 'Coolify did not answer in time.',
  unreachable: 'Coolify cannot be reached.',
  upstream: 'Coolify returned a server error.',
  bad_response: 'Coolify sent an unexpected response.',
} as const;

export class CoolifyError extends Error {
  constructor(public kind: keyof typeof MESSAGES, public retryAfterSec?: number) {
    super(MESSAGES[kind]);
  }
}

export interface CoolifyClientOptions { baseUrl: string; token: string; timeoutMs?: number; fetch?: typeof fetch }

export function createCoolifyClient({ baseUrl, token, timeoutMs = 10_000, fetch: send = fetch }: CoolifyClientOptions) {
  const root = `${baseUrl.replace(/\/+$/, '').replace(/\/api\/v1$/, '')}/api/v1`;
  return {
    /** Parsed JSON, or the body as text (/version answers in plain text). */
    async get(path: string, query: Record<string, string | number | boolean> = {}): Promise<unknown> {
      if (!allowedPath(path)) throw new Error(`Coolify path not allowed: ${path}`);
      const params = new URLSearchParams(Object.entries(query).map(([k, v]): [string, string] => [k, String(v)])).toString();
      let res: Response;
      let body: string;
      try {
        res = await send(`${root}${path}${params ? `?${params}` : ''}`, {
          method: 'GET',
          headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
          redirect: 'error', // never carry the token to wherever a redirect points
          signal: AbortSignal.timeout(timeoutMs),
        });
        body = await res.text();
      } catch (err) {
        throw new CoolifyError((err as Error).name === 'TimeoutError' ? 'timeout' : 'unreachable');
      }
      if (res.status === 401) throw new CoolifyError('auth');
      if (res.status === 403) throw new CoolifyError('forbidden');
      if (res.status === 404) throw new CoolifyError('not_found');
      if (res.status === 429) throw new CoolifyError('rate_limited', Number(res.headers.get('retry-after')) || 60);
      if (res.status === 400 || res.status === 422) throw new CoolifyError('bad_request');
      if (!res.ok) throw new CoolifyError('upstream');
      try {
        return JSON.parse(body) as unknown;
      } catch {
        return body;
      }
    },
  };
}
export type CoolifyClient = ReturnType<typeof createCoolifyClient>;
