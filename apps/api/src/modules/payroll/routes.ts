// Payroll (semi-monthly, PH): draft → submitted (shows in Approvals) → approved → locked. Pay is computed from attendance
// minutes, approved leave and each employee's daily rate; deductions come from the DeductionRule table, never from code.
// Pay data is sensitive personal information (RA 10173): payroll.* permissions only, every write audited.
import { Prisma } from '@greenscape/database';
import { DEDUCTION_CONFIGS, DEDUCTION_KINDS, Decision, DeductionRuleInput, PayRateInput, PayrollRunCreate, z, type DeductionConfig, type DeductionKind } from '@greenscape/validation';
import { Router } from 'express';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { audit } from '../../lib/audit.ts';
import type { Deps } from '../../lib/deps.ts';
import { AppError } from '../../lib/errors.ts';
import { registry } from '../../lib/openapi.ts';
import { currentAuth, requirePermission } from '../../middleware/auth.ts';
import { addDays } from '../attendance/time.ts';
import { payslip, periodOf } from './compute.ts';

for (const [m, p, s] of [
  ['get', '/v1/payroll/runs', 'Payroll runs, newest first (payroll.read)'],
  ['post', '/v1/payroll/runs', 'Create and compute the draft run for the half-month containing `date` (payroll.manage)'],
  ['get', '/v1/payroll/runs/{id}', 'A run with its payslips and employees missing a rate (payroll.read)'],
  ['post', '/v1/payroll/runs/{id}/compute', 'Recompute a draft run (payroll.manage)'],
  ['post', '/v1/payroll/runs/{id}/submit', 'Send a draft for approval (payroll.manage)'],
  ['post', '/v1/payroll/runs/{id}/decision', 'Approve, or decline back to draft (payroll.approve; not the submitter)'],
  ['post', '/v1/payroll/runs/{id}/lock', 'Lock an approved run (payroll.manage)'],
  ['get', '/v1/payroll/runs/{id}/payslips/{employeeId}.pdf', 'Payslip PDF of an approved or locked run (payroll.read)'],
  ['get', '/v1/payroll/rates', 'Current daily rate of each active employee (payroll.read)'],
  ['put', '/v1/payroll/rates/{employeeId}', 'Set a daily rate from a date (payroll.manage)'],
  ['get', '/v1/payroll/deductions', 'Deduction rules in effect today, and their history (payroll.read)'],
  ['put', '/v1/payroll/deductions/{kind}', 'Set a deduction rule from a date (payroll.manage)'],
] as const) registry.registerPath({ method: m, path: p, tags: ['payroll'], auth: true, summary: s, responses: { 200: { description: 'ok' } } });

type Tx = Prisma.TransactionClient;
const Id = z.string().uuid();
const D = (s: string) => new Date(`${s}T00:00:00Z`);
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const ACTIVE = ['ACTIVE', 'PROBATION', 'ON_LEAVE'] as const;

/** The rule of each kind in effect on a date. */
async function rulesOn(tx: Tx, date: string): Promise<DeductionConfig> {
  const out: Partial<DeductionConfig> = {};
  for (const kind of DEDUCTION_KINDS) {
    const r = await tx.deductionRule.findFirst({ where: { kind, effectiveFrom: { lte: D(date) } }, orderBy: { effectiveFrom: 'desc' } });
    if (!r) throw AppError.conflict(`No ${kind} rule in effect on ${date}. Set it under Payroll > Deductions.`);
    (out as Record<string, unknown>)[kind] = DEDUCTION_CONFIGS[kind].parse(r.config);
  }
  return out as DeductionConfig;
}

/** Latest rate per employee effective on `date`. */
async function ratesOn(tx: Tx, date: string) {
  const rows = await tx.payRate.findMany({ where: { effectiveFrom: { lte: D(date) } }, orderBy: { effectiveFrom: 'desc' } });
  const out = new Map<string, number>();
  for (const r of rows) if (!out.has(r.employeeId)) out.set(r.employeeId, r.dailyRateCentavos);
  return out;
}

async function compute(tx: Tx, runId: string) {
  const run = await tx.payrollRun.findUniqueOrThrow({ where: { id: runId } });
  const start = ymd(run.periodStart);
  const end = ymd(run.periodEnd);
  const [rules, rates, worked, leaveDays, leave] = await Promise.all([
    rulesOn(tx, end),
    ratesOn(tx, end),
    tx.attendanceRecord.groupBy({ by: ['employeeId'], where: { workDate: { gte: run.periodStart, lte: run.periodEnd } }, _sum: { workedMinutes: true } }),
    tx.attendanceRecord.findMany({ where: { status: 'ON_LEAVE', workDate: { gte: run.periodStart, lte: run.periodEnd } }, select: { employeeId: true, workDate: true } }),
    tx.leaveRequest.findMany({ where: { status: 'APPROVED', startDate: { lte: run.periodEnd }, endDate: { gte: run.periodStart } }, select: { employeeId: true, startDate: true, endDate: true, halfDay: true } }),
  ]);
  const minutes = new Map(worked.map((w) => [w.employeeId, w._sum.workedMinutes ?? 0]));
  // Paid leave: a whole day for each leave day the attendance board marks ON_LEAVE (rest days are not), half for a half day.
  const paidLeave = new Map<string, number>();
  for (const l of leave) {
    for (let d = ymd(l.startDate) < start ? start : ymd(l.startDate); d <= end && d <= ymd(l.endDate); d = addDays(d, 1)) {
      const marked = leaveDays.some((r) => r.employeeId === l.employeeId && ymd(r.workDate) === d);
      if (l.halfDay || marked) paidLeave.set(l.employeeId, (paidLeave.get(l.employeeId) ?? 0) + (l.halfDay ? 0.5 : 1));
    }
  }
  // A payslip for everyone with a rate and something to pay: time worked or paid leave in the period.
  const due = [...new Set([...minutes.keys(), ...paidLeave.keys()])].filter((id) => rates.has(id) && ((minutes.get(id) ?? 0) > 0 || (paidLeave.get(id) ?? 0) > 0));
  const employees = await tx.employee.findMany({ where: { id: { in: due } }, select: { id: true, firstName: true, lastName: true } });
  await tx.payslip.deleteMany({ where: { runId } });
  await tx.payslip.createMany({
    data: employees.map((e) => {
      const p = payslip({ dailyRate: rates.get(e.id)!, workedMinutes: minutes.get(e.id) ?? 0, paidLeaveDays: paidLeave.get(e.id) ?? 0 }, rules);
      return {
        runId, employeeId: e.id, employeeName: `${e.firstName} ${e.lastName}`, dailyRateCentavos: rates.get(e.id)!, workedMinutes: minutes.get(e.id) ?? 0,
        paidLeaveDays: paidLeave.get(e.id) ?? 0, basicCentavos: p.basic, leavePayCentavos: p.leavePay, grossCentavos: p.gross,
        sssCentavos: p.sss, philhealthCentavos: p.philhealth, pagibigCentavos: p.pagibig, taxCentavos: p.tax, netCentavos: p.net,
      };
    }),
  });
  await tx.payrollRun.update({ where: { id: runId }, data: { computedAt: new Date() } });
  return employees.length;
}

const peso = (c: number) => `PHP ${(c / 100).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; // the PDF's standard font has no ₱ glyph

async function payslipPdf(run: { number: string; periodStart: Date; periodEnd: Date; status: string }, s: Prisma.PayslipGetPayload<object>) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Payslip ${run.number} ${s.employeeName}`);
  const page = pdf.addPage([420, 595]); // A5
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let y = 555;
  const line = (label: string, value = '', opts: { b?: boolean; gap?: number } = {}) => {
    page.drawText(label, { x: 36, y, size: 10, font: opts.b ? bold : font });
    if (value) page.drawText(value, { x: 384 - (opts.b ? bold : font).widthOfTextAtSize(value, 10), y, size: 10, font: opts.b ? bold : font });
    y -= opts.gap ?? 16;
  };
  page.drawText('Greenscape Landscaping', { x: 36, y, size: 14, font: bold, color: rgb(0.1, 0.35, 0.2) });
  y -= 22;
  line(`Payslip ${run.number}`, `${ymd(run.periodStart)} to ${ymd(run.periodEnd)}`);
  line(s.employeeName, run.status === 'LOCKED' ? 'Final' : 'Approved', { b: true, gap: 26 });
  line('Daily rate', peso(s.dailyRateCentavos));
  line('Hours worked', (s.workedMinutes / 60).toFixed(2));
  line('Paid leave (days)', Number(s.paidLeaveDays).toFixed(1), { gap: 24 });
  line('Basic pay', peso(s.basicCentavos));
  line('Leave pay', peso(s.leavePayCentavos));
  line('Gross pay', peso(s.grossCentavos), { b: true, gap: 24 });
  line('SSS', `- ${peso(s.sssCentavos)}`);
  line('PhilHealth', `- ${peso(s.philhealthCentavos)}`);
  line('Pag-IBIG', `- ${peso(s.pagibigCentavos)}`);
  line('Withholding tax', `- ${peso(s.taxCentavos)}`, { gap: 24 });
  line('Net pay', peso(s.netCentavos), { b: true, gap: 40 });
  page.drawText('Overtime and holiday premiums are not included. Questions: see HR.', { x: 36, y, size: 8, font, color: rgb(0.4, 0.4, 0.4) });
  return Buffer.from(await pdf.save());
}

export function payrollRoutes({ db, events }: Deps) {
  const r = Router();
  const me = (res: Parameters<typeof currentAuth>[0]) => currentAuth(res).userId;
  /** Move a run from one status to the next only if it is still where we expect (two people clicking at once). */
  const move = async (tx: Tx, id: string, from: string, data: Prisma.PayrollRunUpdateManyMutationInput, msg: string) => {
    const { count } = await tx.payrollRun.updateMany({ where: { id, status: from as 'DRAFT' }, data });
    if (!count) {
      if (!(await tx.payrollRun.count({ where: { id } }))) throw AppError.notFound('Payroll run not found');
      throw AppError.conflict(msg);
    }
  };

  r.get('/runs', requirePermission('payroll.read'), async (_req, res) => {
    const runs = await db.payrollRun.findMany({ orderBy: { periodStart: 'desc' }, take: 48, include: { _count: { select: { payslips: true } } } });
    const totals = await db.payslip.groupBy({ by: ['runId'], where: { runId: { in: runs.map((x) => x.id) } }, _sum: { grossCentavos: true, netCentavos: true } });
    res.json(runs.map((x) => {
      const t = totals.find((y) => y.runId === x.id)?._sum;
      return { id: x.id, number: x.number, periodStart: ymd(x.periodStart), periodEnd: ymd(x.periodEnd), status: x.status, employees: x._count.payslips, grossCentavos: t?.grossCentavos ?? 0, netCentavos: t?.netCentavos ?? 0 };
    }));
  });

  r.post('/runs', requirePermission('payroll.manage'), async (req, res) => {
    const p = periodOf(PayrollRunCreate.parse(req.body).date);
    const run = await db.$transaction(async (tx) => {
      const created = await tx.payrollRun.create({ data: { number: p.number, periodStart: D(p.start), periodEnd: D(p.end) } });
      const n = await compute(tx, created.id);
      await audit(tx, req, res, { action: 'payroll.run.create', entityType: 'PayrollRun', entityId: created.id, after: { number: p.number, payslips: n } });
      return created;
    }).catch((err: unknown) => {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw AppError.conflict(`A payroll run for ${p.start} to ${p.end} already exists.`);
      throw err;
    });
    res.status(201).json({ id: run.id, number: run.number });
  });

  r.get('/runs/:id', requirePermission('payroll.read'), async (req, res) => {
    const run = await db.payrollRun.findUnique({ where: { id: Id.parse(req.params.id) }, include: { payslips: { orderBy: { employeeName: 'asc' } } } });
    if (!run) throw AppError.notFound('Payroll run not found');
    const rates = await ratesOn(db, ymd(run.periodEnd));
    const missing = await db.employee.findMany({ where: { employmentStatus: { in: [...ACTIVE] }, id: { notIn: [...rates.keys()] } }, select: { id: true, firstName: true, lastName: true } });
    const users = await db.user.findMany({ where: { id: { in: [run.submittedById, run.decidedById].filter((x): x is string => !!x) } }, select: { id: true, displayName: true, email: true } });
    const who = (id: string | null) => { const u = users.find((x) => x.id === id); return u ? (u.displayName ?? u.email) : null; };
    res.json({
      id: run.id, number: run.number, periodStart: ymd(run.periodStart), periodEnd: ymd(run.periodEnd), status: run.status,
      computedAt: run.computedAt?.toISOString() ?? null, submittedBy: who(run.submittedById), decidedBy: who(run.decidedById), decisionNote: run.decisionNote,
      mine: run.submittedById === me(res),
      payslips: run.payslips.map(({ paidLeaveDays, ...s }) => ({ ...s, paidLeaveDays: Number(paidLeaveDays) })),
      missingRates: missing.map((e) => ({ id: e.id, name: `${e.firstName} ${e.lastName}` })),
    });
  });

  r.post('/runs/:id/compute', requirePermission('payroll.manage'), async (req, res) => {
    const id = Id.parse(req.params.id);
    const n = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "PayrollRun" WHERE "id" = ${id}::uuid FOR UPDATE`;
      const run = await tx.payrollRun.findUnique({ where: { id } });
      if (!run) throw AppError.notFound('Payroll run not found');
      if (run.status !== 'DRAFT') throw AppError.conflict('Only a draft can be recomputed.');
      const count = await compute(tx, id);
      await audit(tx, req, res, { action: 'payroll.run.compute', entityType: 'PayrollRun', entityId: id, after: { payslips: count } });
      return count;
    });
    res.json({ id, payslips: n });
  });

  r.post('/runs/:id/submit', requirePermission('payroll.manage'), async (req, res) => {
    const id = Id.parse(req.params.id);
    await db.$transaction(async (tx) => {
      if (!(await tx.payslip.count({ where: { runId: id } }))) throw AppError.conflict('There are no payslips to submit. Set daily rates, then recompute.');
      await move(tx, id, 'DRAFT', { status: 'SUBMITTED', submittedById: me(res), submittedAt: new Date(), decidedById: null, decidedAt: null, decisionNote: null }, 'Only a draft can be submitted.');
      await audit(tx, req, res, { action: 'payroll.run.submit', entityType: 'PayrollRun', entityId: id });
    });
    await events.emit('payroll.submitted', { runId: id });
    res.json({ id, status: 'SUBMITTED' });
  });

  r.post('/runs/:id/decision', requirePermission('payroll.approve'), async (req, res) => {
    const id = Id.parse(req.params.id);
    const { decision, note } = Decision.parse(req.body);
    const status = decision === 'APPROVED' ? 'APPROVED' : 'DRAFT';
    await db.$transaction(async (tx) => {
      const run = await tx.payrollRun.findUnique({ where: { id }, select: { submittedById: true } });
      if (!run) throw AppError.notFound('Payroll run not found');
      if (run.submittedById === me(res)) throw AppError.forbidden('You cannot approve a payroll you submitted. Ask another approver.');
      await move(tx, id, 'SUBMITTED', { status, decidedById: me(res), decidedAt: new Date(), decisionNote: note ?? null }, 'This payroll is not waiting for approval.');
      await audit(tx, req, res, { action: `payroll.run.${decision.toLowerCase()}`, entityType: 'PayrollRun', entityId: id, after: { status, note } });
    });
    await events.emit('payroll.decided', { runId: id });
    res.json({ id, status });
  });

  r.post('/runs/:id/lock', requirePermission('payroll.manage'), async (req, res) => {
    const id = Id.parse(req.params.id);
    await db.$transaction(async (tx) => {
      await move(tx, id, 'APPROVED', { status: 'LOCKED', lockedAt: new Date() }, 'Only an approved payroll can be locked.');
      await audit(tx, req, res, { action: 'payroll.run.lock', entityType: 'PayrollRun', entityId: id });
    });
    res.json({ id, status: 'LOCKED' });
  });

  r.get('/runs/:id/payslips/:file', requirePermission('payroll.read'), async (req, res) => {
    const id = Id.parse(req.params.id);
    const employeeId = Id.parse(String(req.params.file).replace(/\.pdf$/, ''));
    const s = await db.payslip.findUnique({ where: { runId_employeeId: { runId: id, employeeId } }, include: { run: true } });
    if (!s) throw AppError.notFound('Payslip not found');
    if (s.run.status !== 'APPROVED' && s.run.status !== 'LOCKED') throw AppError.conflict('Payslips are issued once the payroll is approved.');
    const pdf = await payslipPdf(s.run, s);
    res.set({ 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="payslip-${s.run.number}-${s.employeeName.replace(/[^\w-]+/g, '-')}.pdf"`, 'cache-control': 'no-store' }).send(pdf);
  });

  r.get('/rates', requirePermission('payroll.read'), async (_req, res) => {
    const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
    const [employees, rates] = await Promise.all([
      db.employee.findMany({ where: { employmentStatus: { in: [...ACTIVE] } }, orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }], select: { id: true, firstName: true, lastName: true, position: true } }),
      db.payRate.findMany({ orderBy: { effectiveFrom: 'desc' } }),
    ]);
    res.json(employees.map((e) => {
      const mine = rates.filter((x) => x.employeeId === e.id);
      const current = mine.find((x) => ymd(x.effectiveFrom) <= today);
      const next = mine.find((x) => ymd(x.effectiveFrom) > today && (!current || x.effectiveFrom > current.effectiveFrom));
      return { employeeId: e.id, name: `${e.firstName} ${e.lastName}`, position: e.position, dailyRateCentavos: current?.dailyRateCentavos ?? null, effectiveFrom: current ? ymd(current.effectiveFrom) : null, upcoming: next ? { dailyRateCentavos: next.dailyRateCentavos, effectiveFrom: ymd(next.effectiveFrom) } : null };
    }));
  });

  r.put('/rates/:employeeId', requirePermission('payroll.manage'), async (req, res) => {
    const employeeId = Id.parse(req.params.employeeId);
    const b = PayRateInput.parse(req.body);
    await db.$transaction(async (tx) => {
      if (!(await tx.employee.count({ where: { id: employeeId } }))) throw AppError.notFound('Employee not found');
      const before = await tx.payRate.findUnique({ where: { employeeId_effectiveFrom: { employeeId, effectiveFrom: D(b.effectiveFrom) } } });
      await tx.payRate.upsert({ where: { employeeId_effectiveFrom: { employeeId, effectiveFrom: D(b.effectiveFrom) } }, create: { employeeId, effectiveFrom: D(b.effectiveFrom), dailyRateCentavos: b.dailyRate }, update: { dailyRateCentavos: b.dailyRate } });
      await audit(tx, req, res, { action: 'payroll.rate.set', entityType: 'Employee', entityId: employeeId, before: before && { dailyRateCentavos: before.dailyRateCentavos }, after: { dailyRateCentavos: b.dailyRate, effectiveFrom: b.effectiveFrom } });
    });
    res.json({ employeeId, dailyRateCentavos: b.dailyRate, effectiveFrom: b.effectiveFrom });
  });

  r.get('/deductions', requirePermission('payroll.read'), async (_req, res) => {
    const rows = await db.deductionRule.findMany({ orderBy: [{ kind: 'asc' }, { effectiveFrom: 'desc' }] });
    res.json(rows.map((x) => ({ kind: x.kind, effectiveFrom: ymd(x.effectiveFrom), config: x.config, updatedAt: x.updatedAt.toISOString() })));
  });

  r.put('/deductions/:kind', requirePermission('payroll.manage'), async (req, res) => {
    const kind = z.enum(DEDUCTION_KINDS as [DeductionKind, ...DeductionKind[]]).parse(req.params.kind);
    const b = DeductionRuleInput.parse(req.body);
    const parsed = DEDUCTION_CONFIGS[kind].safeParse(b.config);
    if (!parsed.success) throw AppError.badRequest('This rule is not valid.', parsed.error.issues.map((i) => ({ path: ['config', ...i.path].join('.'), message: i.message })));
    const config = parsed.data as Prisma.InputJsonValue;
    await db.$transaction(async (tx) => {
      const key = { kind_effectiveFrom: { kind, effectiveFrom: D(b.effectiveFrom) } };
      const before = await tx.deductionRule.findUnique({ where: key });
      await tx.deductionRule.upsert({ where: key, create: { kind, effectiveFrom: D(b.effectiveFrom), config }, update: { config } });
      await audit(tx, req, res, { action: 'payroll.deduction.set', entityType: 'DeductionRule', entityId: `${kind}:${b.effectiveFrom}`, before: before?.config, after: config });
    });
    res.json({ kind, effectiveFrom: b.effectiveFrom, config });
  });

  return r;
}
