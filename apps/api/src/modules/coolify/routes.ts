// Developer → Infrastructure → Coolify monitoring (system.monitor). Read-only: GET routes only, here and towards Coolify.
import { CoolifyDeploymentPage, CoolifyDeploymentsQuery, CoolifyHistory, CoolifyLogs, CoolifyLogsQuery, CoolifyOverview, z } from '@greenscape/validation';
import { Router } from 'express';
import type { Deps } from '../../lib/deps.ts';
import { AppError } from '../../lib/errors.ts';
import { registry } from '../../lib/openapi.ts';
import { requirePermission } from '../../middleware/auth.ts';
import { containerLogs, deploymentLogs, deploymentPage, logPath, overview, serverHistory } from './service.ts';

const OverviewQuery = z.object({ refresh: z.enum(['1']).optional() });
const HistoryQuery = z.object({ hours: z.coerce.number().int().min(1).max(168).default(24) });
const Uuid = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const LogParams = z.object({ kind: z.enum(['application', 'database', 'service']), uuid: Uuid });

const BASE = '/v1/admin/coolify';
const spec = (path: string, summary: string, schema: z.ZodType, query?: z.ZodType) =>
  registry.registerPath({ method: 'get', path: `${BASE}${path}`, tags: ['coolify'], auth: true, summary: `${summary} (system.monitor).`, query, responses: { 200: { description: 'ok', schema } } });
spec('/overview', 'Connection state and the latest snapshot of servers, applications, databases and services; refresh=1 polls now', CoolifyOverview, OverviewQuery);
spec('/history', 'Server reachability and resource counts over time, from this app\'s own polls', CoolifyHistory, HistoryQuery);
spec('/deployments', 'Deployment history, newest first', CoolifyDeploymentPage, CoolifyDeploymentsQuery);
spec('/deployments/{uuid}/logs', 'One deployment\'s build log, secrets masked', CoolifyLogs);
spec('/logs/{kind}/{uuid}', 'Container logs of an application, database or service, secrets masked', CoolifyLogs, CoolifyLogsQuery);

export function coolifyRoutes(deps: Deps) {
  const r = Router();
  r.use(requirePermission('system.monitor'));

  r.get('/overview', async (req, res) => {
    res.json(await overview(deps, OverviewQuery.parse(req.query).refresh === '1'));
  });
  r.get('/history', async (req, res) => {
    res.json(await serverHistory(deps, HistoryQuery.parse(req.query).hours));
  });
  r.get('/deployments', async (req, res) => {
    res.json(await deploymentPage(deps, CoolifyDeploymentsQuery.parse(req.query)));
  });
  r.get('/deployments/:uuid/logs', async (req, res) => {
    res.json(await deploymentLogs(deps, Uuid.parse(req.params.uuid)));
  });
  r.get('/logs/:kind/:uuid', async (req, res) => {
    const { kind, uuid } = LogParams.parse(req.params);
    const q = CoolifyLogsQuery.parse(req.query);
    const path = await logPath(deps, kind, uuid, q.container);
    if (!path) throw AppError.notFound('No such resource');
    res.json(await containerLogs(deps, path, q.lines, q.q));
  });
  return r;
}
