// What /v1/admin/coolify returns. Only these fields ever leave the API: Coolify's own responses are never passed on.
// `null` means "Coolify did not tell us", which the console shows as unavailable (never as zero).
import { z } from 'zod';

const text = z.string().nullable();
const num = z.number().nullable();

export const CoolifyStatus = z.object({ state: z.string(), health: text });
export type CoolifyStatus = z.infer<typeof CoolifyStatus>;

export const CoolifyDeployment = z.object({
  uuid: z.string(),
  appUuid: text,
  appName: text,
  serverName: text,
  status: z.string(),
  commit: text,
  commitMessage: text,
  createdAt: text,
  finishedAt: text,
  restartOnly: z.boolean(),
  rollback: z.boolean(),
});
export type CoolifyDeployment = z.infer<typeof CoolifyDeployment>;

export const CoolifyServer = z.object({
  uuid: z.string(),
  name: z.string(),
  ip: text,
  online: z.boolean().nullable(),
  usable: z.boolean().nullable(),
  resources: z.object({ total: z.number(), running: z.number(), stopped: z.number() }).nullable(),
  /** Share of successful polls in the last 24 h that found the server reachable, 0–1. */
  availability: num,
  metrics: z.object({ cpuPercent: num, memoryPercent: num, diskPercent: num, networkBytesPerSec: num }),
});
export type CoolifyServer = z.infer<typeof CoolifyServer>;

export const CoolifyApplication = z.object({
  uuid: z.string(),
  name: z.string(),
  project: text,
  environment: text,
  server: text,
  status: CoolifyStatus,
  url: text,
  repository: text,
  branch: text,
  commit: text,
  buildPack: text,
  lastDeployment: CoolifyDeployment.nullable(),
  availability: num,
});
export type CoolifyApplication = z.infer<typeof CoolifyApplication>;

/** A database, or a service with the containers it is made of. */
export const CoolifyResource = z.object({
  uuid: z.string(),
  name: z.string(),
  kind: z.enum(['database', 'service']),
  type: text,
  project: text,
  environment: text,
  server: text,
  status: CoolifyStatus,
  containers: z.array(z.object({ uuid: z.string(), name: z.string(), kind: z.enum(['application', 'database']), status: CoolifyStatus })),
});
export type CoolifyResource = z.infer<typeof CoolifyResource>;

export const CoolifySnapshot = z.object({
  /** A list is null when the token may not read it. */
  servers: z.array(CoolifyServer).nullable(),
  applications: z.array(CoolifyApplication).nullable(),
  resources: z.array(CoolifyResource).nullable(),
  deploymentStats: z.object({ days: z.number(), succeeded: z.number(), failed: z.number(), cancelled: z.number(), active: z.number() }),
  health: z.enum(['healthy', 'degraded', 'down', 'unknown']),
  issues: z.array(z.string()),
});
export type CoolifySnapshot = z.infer<typeof CoolifySnapshot>;

export const CoolifyOverview = z.object({
  configured: z.boolean(),
  pollIntervalSec: z.number(),
  connection: z.object({ ok: z.boolean(), instance: text, version: text, error: text, lastSuccessAt: text, lastAttemptAt: text }),
  data: CoolifySnapshot.nullable(),
});
export type CoolifyOverview = z.infer<typeof CoolifyOverview>;

export const CoolifyHistory = z.object({
  hours: z.number(),
  points: z.array(z.object({ at: z.string(), servers: z.record(z.string(), z.object({ online: z.number(), running: z.number(), stopped: z.number() })) })),
});
export type CoolifyHistory = z.infer<typeof CoolifyHistory>;

export const CoolifyDeploymentsQuery = z.object({
  page: z.coerce.number().int().min(1).max(500).default(1),
  status: z.enum(['queued', 'in_progress', 'finished', 'failed', 'cancelled-by-user', 'skipped']).optional(),
  application: z.string().max(64).optional(),
});
export const CoolifyDeploymentPage = z.object({ page: z.number(), pageSize: z.number(), total: z.number(), items: z.array(CoolifyDeployment) });

export const CoolifyLogsQuery = z.object({
  lines: z.coerce.number().int().min(10).max(2000).default(200),
  q: z.string().trim().max(120).optional(),
  /** A container of a service. */
  container: z.string().max(64).optional(),
});
export const CoolifyLogs = z.object({ available: z.boolean(), reason: text, total: z.number(), lines: z.array(z.string()) });
export type CoolifyLogs = z.infer<typeof CoolifyLogs>;
