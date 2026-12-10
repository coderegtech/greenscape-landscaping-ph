// Coolify responses → our shapes. These schemas are an allow-list: zod drops every field not named here, which matters
// because a token that may read logs also gets database passwords, connection strings and compose files back.
import { z, type CoolifyDeployment, type CoolifyStatus } from '@greenscape/validation';
import { CoolifyError } from './client.ts';

const str = z.string().nullish().catch(null);
const bool = z.boolean().nullish().catch(null);
const id = z.union([z.number(), z.string()]).nullish().catch(null);

export const RawServer = z.object({ uuid: z.string(), name: str, ip: str, is_reachable: bool, is_usable: bool, settings: z.object({ is_reachable: bool, is_usable: bool }).nullish().catch(null) });
export const RawProject = z.object({ uuid: z.string(), name: str });
export const RawEnvironment = z.object({ id: z.union([z.number(), z.string()]), name: str });
export const RawApplication = z.object({ uuid: z.string(), name: str, status: str, environment_id: id, fqdn: str, git_repository: str, git_branch: str, git_commit_sha: str, build_pack: str });
const RawContainer = z.object({ uuid: z.string(), name: str, human_name: str, status: str });
const containers = z.array(RawContainer).nullish().catch(null);
export const RawDatabase = z.object({ uuid: z.string(), name: str, status: str, environment_id: id, database_type: str, image: str });
export const RawService = z.object({ uuid: z.string(), name: str, status: str, environment_id: id, service_type: str, applications: containers, databases: containers });
export const RawServerResource = z.object({ uuid: z.string(), status: str });
export const RawDeployment = z.object({
  deployment_uuid: z.string(), application_name: str, server_name: str, status: str, commit: str, commit_message: str,
  created_at: str, updated_at: str, finished_at: str, restart_only: bool, rollback: bool,
});

/** A list endpoint's items; an item without the fields we cannot do without is skipped, not fatal. */
export function list<T extends z.ZodType>(schema: T, body: unknown): z.infer<T>[] {
  if (!Array.isArray(body)) throw new CoolifyError('bad_response');
  return body.flatMap((item) => { const r = schema.safeParse(item); return r.success ? [r.data] : []; });
}

/** "running:healthy", "exited:unhealthy", "running:unknown:excluded", or "running (healthy)". */
export function parseStatus(raw: string | null | undefined): CoolifyStatus {
  const [state, health] = (raw ?? '').toLowerCase().split(/[:()]/).map((s) => s.trim());
  return { state: state || 'unknown', health: !health || health === 'unknown' ? null : health };
}

// Defence in depth on top of Coolify's own log sanitising.
const SECRETS: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, '[private key removed]'],
  [/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/'"]*@/gi, '$1***@'], // credentials inside URLs and connection strings
  [/\b(bearer|basic)\s+[A-Za-z0-9._~+/=|-]{8,}/gi, '$1 ***'],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '***'], // JWTs
  [/\b(sk|rk|ghp|gho|ghs|glpat|xox[abp])[-_][A-Za-z0-9_-]{12,}/g, '***'],
  [/(--(?:build-arg|env)(?:\s+|=)|\s-e\s+)([A-Za-z_][A-Za-z0-9_]*)=('[^']*'|"[^"]*"|\S+)/g, '$1$2=***'],
  [/([A-Za-z0-9_.-]*(?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|authorization|database_url|redis_url|mongo(?:db)?_url)[A-Za-z0-9_.-]*["']?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;&}]+)/gi, '$1***'],
];
export const redact = (text: string) => SECRETS.reduce((s, [pattern, to]) => s.replace(pattern, to), text);

/** Drops `user:token@` from a repository or site address. */
export const withoutCredentials = (url: string | null | undefined) => (url ? redact(url) : null);

export const FINAL = ['finished', 'failed', 'cancelled-by-user', 'skipped'];
const iso = (s: string | null | undefined) => (s && !Number.isNaN(Date.parse(s)) ? new Date(s).toISOString() : null);

export function toDeployment(d: z.infer<typeof RawDeployment>, appUuid: string | null): CoolifyDeployment {
  const status = d.status || 'unknown';
  return {
    uuid: d.deployment_uuid,
    appUuid,
    appName: d.application_name ?? null,
    serverName: d.server_name ?? null,
    status,
    commit: d.commit ?? null,
    commitMessage: d.commit_message ? redact(d.commit_message).slice(0, 300) : null,
    createdAt: iso(d.created_at),
    finishedAt: iso(d.finished_at) ?? (FINAL.includes(status) ? iso(d.updated_at) : null),
    restartOnly: d.restart_only ?? false,
    rollback: d.rollback ?? false,
  };
}

/** A deployment's `logs`: a JSON array of entries (hidden ones are Coolify's internal commands), or plain text. */
export function deploymentLogLines(raw: string): string[] {
  try {
    const entries = JSON.parse(raw) as unknown;
    if (Array.isArray(entries)) {
      return entries.flatMap((e: { output?: unknown; timestamp?: unknown; hidden?: unknown }) =>
        e?.hidden || typeof e?.output !== 'string' ? [] : redact(e.output).split('\n').map((l) => (typeof e.timestamp === 'string' ? `${e.timestamp} ${l}` : l)));
    }
  } catch { /* plain text */ }
  return redact(raw).split('\n');
}
