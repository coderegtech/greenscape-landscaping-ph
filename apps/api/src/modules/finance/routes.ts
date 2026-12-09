// Finance: manual income and expense entries with receipts, and the monthly P&L / cash flow. Sales and payroll are read
// from their own tables so nothing is entered twice. finance.read / finance.manage; every write audited.
import { BUCKETS } from '@greenscape/storage';
import { FINANCE_CATEGORIES, FinanceEntryInput, FinanceEntryQuery, FinanceYear, z } from '@greenscape/validation';
import { Router } from 'express';
import { audit } from '../../lib/audit.ts';
import type { Deps } from '../../lib/deps.ts';
import { AppError } from '../../lib/errors.ts';
import { registry } from '../../lib/openapi.ts';
import { currentAuth, requirePermission } from '../../middleware/auth.ts';
import { manilaDate, manilaInstant } from '../attendance/time.ts';
import { ATTACHMENT_TYPES, reserveUpload, verifyUpload, type UploadPlace } from '../attendance/uploads.ts';
import { monthly } from './compute.ts';

for (const [m, p, s] of [
  ['get', '/v1/finance/summary', 'Monthly income, expenses, net and running balance for ?year (finance.read)'],
  ['get', '/v1/finance/entries', 'Manual entries for ?month=YYYY-MM, optional ?kind (finance.read)'],
  ['get', '/v1/finance/entries/{id}', 'One entry with a short-lived receipt link (finance.read)'],
  ['post', '/v1/finance/entries', 'Add an income or expense entry (finance.manage)'],
  ['put', '/v1/finance/entries/{id}', 'Edit an entry (finance.manage)'],
  ['delete', '/v1/finance/entries/{id}', 'Delete an entry (finance.manage)'],
  ['post', '/v1/finance/receipts', 'Reserve a receipt upload: photo or PDF, 10 MB (finance.manage)'],
] as const) registry.registerPath({ method: m, path: p, tags: ['finance'], auth: true, summary: s, responses: { 200: { description: 'ok' } } });

const RECEIPTS: UploadPlace = { bucket: BUCKETS.privateDocs.id, prefix: 'finance/pending/', limit: BUCKETS.privateDocs.fileSizeLimit };
const SOLD = ['PAID', 'COMPLETED', 'PARTIALLY_REFUNDED', 'REFUNDED'] as const;
const Id = z.string().uuid();
const D = (s: string) => new Date(`${s}T00:00:00Z`);
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const view = (e: { id: string; kind: string; date: Date; category: string; description: string; amountCentavos: number; receiptId: string | null; createdAt: Date; updatedAt: Date }) =>
  ({ id: e.id, kind: e.kind, date: ymd(e.date), category: e.category, description: e.description, amountCentavos: e.amountCentavos, hasReceipt: !!e.receiptId, createdAt: e.createdAt, updatedAt: e.updatedAt });

export function financeRoutes(deps: Deps) {
  const { db, storage } = deps;
  const r = Router();

  r.get('/summary', requirePermission('finance.read'), async (req, res) => {
    const { year } = FinanceYear.parse(req.query);
    const from = `${year}-01-01`, to = `${year + 1}-01-01`;
    const [orders, runs, entries] = await Promise.all([
      db.order.findMany({ where: { status: { in: [...SOLD] }, placedAt: { gte: manilaInstant(from, '00:00'), lt: manilaInstant(to, '00:00') } }, select: { total: true, placedAt: true, payments: { select: { isTest: true, refunds: { select: { amount: true, status: true } } } } } }),
      db.payrollRun.findMany({ where: { status: { in: ['APPROVED', 'LOCKED'] }, periodEnd: { gte: D(from), lt: D(to) } }, select: { periodEnd: true, payslips: { select: { grossCentavos: true } } } }),
      db.financeEntry.findMany({ where: { date: { gte: D(from), lt: D(to) } }, select: { kind: true, date: true, category: true, amountCentavos: true } }),
    ]);
    const sales = orders.map((o) => ({
      month: manilaDate(o.placedAt).slice(0, 7),
      centavos: Math.round((Number(o.total) - o.payments.flatMap((p) => p.refunds).filter((x) => x.status !== 'failed').reduce((n, x) => n + Number(x.amount), 0)) * 100),
    }));
    const payroll = runs.map((run) => ({ month: ymd(run.periodEnd).slice(0, 7), centavos: run.payslips.reduce((n, s) => n + s.grossCentavos, 0) }));
    const manual = entries.map((e) => ({ kind: e.kind, category: e.category, month: ymd(e.date).slice(0, 7), centavos: e.amountCentavos }));
    res.json({ year, includesTest: orders.some((o) => o.payments.some((p) => p.isTest)), categories: FINANCE_CATEGORIES, months: monthly(year, sales, payroll, manual) });
  });

  r.get('/entries', requirePermission('finance.read'), async (req, res) => {
    const { month, kind } = FinanceEntryQuery.parse(req.query);
    const [y, m] = month.split('-').map(Number) as [number, number];
    const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
    const rows = await db.financeEntry.findMany({ where: { kind, date: { gte: D(`${month}-01`), lt: D(next) } }, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }] });
    res.json(rows.map(view));
  });

  r.get('/entries/:id', requirePermission('finance.read'), async (req, res) => {
    const e = await db.financeEntry.findUnique({ where: { id: Id.parse(req.params.id) } });
    if (!e) throw AppError.notFound('Entry not found');
    const media = e.receiptId ? await db.mediaAsset.findUnique({ where: { id: e.receiptId } }) : null;
    res.json({ ...view(e), receipt: media ? { mimeType: media.mimeType, url: await storage.signedUrl(RECEIPTS.bucket, media.path, 300) } : null });
  });

  r.post('/receipts', requirePermission('finance.manage'), async (req, res) => {
    const { contentType, size } = z.object({ contentType: z.enum(ATTACHMENT_TYPES as [string, ...string[]]), size: z.number().int().positive().max(RECEIPTS.limit) }).parse(req.body);
    res.status(201).json(await reserveUpload(deps, currentAuth(res).userId, contentType, size, RECEIPTS));
  });

  const claim = async (receiptId: string | null | undefined, userId: string) => {
    if (receiptId) await verifyUpload(deps, receiptId, userId, ATTACHMENT_TYPES, 'receipt', RECEIPTS);
  };

  r.post('/entries', requirePermission('finance.manage'), async (req, res) => {
    const input = FinanceEntryInput.parse(req.body);
    const userId = currentAuth(res).userId;
    await claim(input.receiptId, userId);
    const e = await db.$transaction(async (tx) => {
      if (input.receiptId) await tx.mediaAsset.update({ where: { id: input.receiptId, refCount: 0 }, data: { refCount: 1 } });
      const created = await tx.financeEntry.create({ data: { kind: input.kind, date: D(input.date), category: input.category, description: input.description, amountCentavos: input.amount, receiptId: input.receiptId ?? null, createdById: userId } });
      await audit(tx, req, res, { action: 'finance.entry.create', entityType: 'FinanceEntry', entityId: created.id, after: view(created) });
      return created;
    });
    res.status(201).json(view(e));
  });

  r.put('/entries/:id', requirePermission('finance.manage'), async (req, res) => {
    const id = Id.parse(req.params.id);
    const input = FinanceEntryInput.parse(req.body);
    const before = await db.financeEntry.findUnique({ where: { id } });
    if (!before) throw AppError.notFound('Entry not found');
    const receiptId = input.receiptId === undefined ? before.receiptId : input.receiptId; // undefined keeps, null removes
    const changed = receiptId !== before.receiptId;
    if (changed) await claim(receiptId, currentAuth(res).userId);
    const e = await db.$transaction(async (tx) => {
      if (changed && receiptId) await tx.mediaAsset.update({ where: { id: receiptId, refCount: 0 }, data: { refCount: 1 } });
      if (changed && before.receiptId) await tx.mediaAsset.update({ where: { id: before.receiptId }, data: { refCount: 0 } }); // swept later
      const updated = await tx.financeEntry.update({ where: { id, updatedAt: before.updatedAt }, data: { kind: input.kind, date: D(input.date), category: input.category, description: input.description, amountCentavos: input.amount, receiptId } })
        .catch(() => { throw AppError.conflict('Someone else changed this entry. Reload and try again.'); });
      await audit(tx, req, res, { action: 'finance.entry.update', entityType: 'FinanceEntry', entityId: id, before: view(before), after: view(updated) });
      return updated;
    });
    res.json(view(e));
  });

  r.delete('/entries/:id', requirePermission('finance.manage'), async (req, res) => {
    const id = Id.parse(req.params.id);
    await db.$transaction(async (tx) => {
      const before = await tx.financeEntry.findUnique({ where: { id } });
      if (!before) throw AppError.notFound('Entry not found');
      await tx.financeEntry.delete({ where: { id } });
      if (before.receiptId) await tx.mediaAsset.update({ where: { id: before.receiptId }, data: { refCount: 0 } });
      await audit(tx, req, res, { action: 'finance.entry.delete', entityType: 'FinanceEntry', entityId: id, before: view(before) });
    });
    res.status(204).end();
  });

  return r;
}
