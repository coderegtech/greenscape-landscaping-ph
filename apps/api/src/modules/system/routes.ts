// The audit log viewer (audit.read).
import { z } from '@greenscape/validation';
import { Router } from 'express';
import type { Deps } from '../../lib/deps.ts';
import { registry } from '../../lib/openapi.ts';
import { requirePermission } from '../../middleware/auth.ts';

registry.registerPath({ method: 'get', path: '/v1/admin/audit', tags: ['system'], auth: true, summary: 'Audit log, newest first; filter by action prefix, actor email, entity (audit.read).', responses: { 200: { description: 'page of entries' } } });

const AuditQuery = z.object({
  action: z.string().trim().max(60).optional(),
  actor: z.string().trim().max(120).optional(),
  entity: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).max(500).default(1),
});

export function systemRoutes({ db }: Deps) {
  const r = Router();

  r.get('/audit', requirePermission('audit.read'), async (req, res) => {
    const q = AuditQuery.parse(req.query);
    const pageSize = 50;
    const where = {
      ...(q.action ? { action: { startsWith: q.action } } : {}),
      ...(q.actor ? { actor: { email: { contains: q.actor, mode: 'insensitive' as const } } } : {}),
      ...(q.entity ? { OR: [{ entityType: q.entity }, { entityId: q.entity }] } : {}),
    };
    const [rows, total] = await Promise.all([
      db.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * pageSize, take: pageSize, include: { actor: { select: { email: true } } } }),
      db.auditLog.count({ where }),
    ]);
    res.json({
      page: q.page, pageSize, total,
      items: rows.map((a) => ({ id: a.id, at: a.createdAt.toISOString(), actor: a.actor?.email ?? null, action: a.action, entityType: a.entityType, entityId: a.entityId, before: a.before, after: a.after })),
    });
  });
  return r;
}
