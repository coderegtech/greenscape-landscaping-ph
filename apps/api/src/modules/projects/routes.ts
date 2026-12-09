// Projects: landscaping jobs with a client, site, dates, crew and budget vs actual (integer centavos).
// A project can be created from an accepted quotation (one project per quotation). Every write is audited.
import { Prisma } from '@greenscape/database';
import { ProjectFromQuotation, ProjectInput, ProjectListQuery, z } from '@greenscape/validation';
import { Router } from 'express';
import { audit } from '../../lib/audit.ts';
import type { Deps } from '../../lib/deps.ts';
import { AppError } from '../../lib/errors.ts';
import { registry } from '../../lib/openapi.ts';
import { requirePermission } from '../../middleware/auth.ts';

for (const [m, p, s] of [
  ['get', '/v1/projects', 'Projects: status, q (projects.read)'],
  ['get', '/v1/projects/crew-options', 'Active employees to pick a crew from: id and name only (projects.manage)'],
  ['get', '/v1/projects/{id}', 'A project with its crew and quotation (projects.read)'],
  ['post', '/v1/projects', 'Create a project (projects.manage). Audited.'],
  ['post', '/v1/projects/from-quotation', 'Create a project from an accepted quotation (projects.manage). Audited; 409 if it already has one.'],
  ['put', '/v1/projects/{id}', 'Update a project and replace its crew (projects.manage). Audited.'],
] as const) registry.registerPath({ method: m, path: p, tags: ['projects'], auth: true, summary: s, responses: { 200: { description: 'ok' } } });

const Id = z.string().uuid();
const yearOf = () => new Date(Date.now() + 8 * 3600_000).getUTCFullYear(); // Manila year
const day = (d: string | null | undefined) => (d ? new Date(`${d}T00:00:00Z`) : null);
const ymd = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;

const include = {
  crew: { include: { employee: { select: { id: true, firstName: true, lastName: true, position: true } } } },
  quotation: { select: { id: true, number: true } },
} satisfies Prisma.ProjectInclude;
type Full = Prisma.ProjectGetPayload<{ include: typeof include }>;

const view = (p: Full) => ({
  id: p.id, number: p.number, name: p.name, clientName: p.clientName, customerId: p.customerId, siteAddress: p.siteAddress, status: p.status,
  startDate: ymd(p.startDate), endDate: ymd(p.endDate), budgetCentavos: p.budgetCentavos, actualCentavos: p.actualCentavos, notes: p.notes,
  quotation: p.quotation, crew: p.crew.map((c) => ({ id: c.employee.id, name: `${c.employee.firstName} ${c.employee.lastName}`, position: c.employee.position })),
  updatedAt: p.updatedAt.toISOString(),
});

type Tx = Prisma.TransactionClient;
async function checkCrew(tx: Tx, ids: string[]) {
  const unique = [...new Set(ids)];
  const found = await tx.employee.count({ where: { id: { in: unique }, employmentStatus: { in: ['ACTIVE', 'PROBATION'] } } });
  if (found !== unique.length) throw AppError.badRequest('Pick crew from active employees.', [{ path: 'crew', message: 'Unknown or inactive employee' }]);
  return unique;
}
const nextNumber = async (tx: Tx) => {
  const [row] = await tx.$queryRaw<{ n: bigint }[]>`SELECT nextval('project_number_seq') AS n`;
  return `PRJ-${yearOf()}-${String(row!.n).padStart(6, '0')}`;
};
const fields = (b: ProjectInput) => ({
  name: b.name, clientName: b.clientName, siteAddress: b.siteAddress, status: b.status, startDate: day(b.startDate), endDate: day(b.endDate),
  budgetCentavos: b.budget, actualCentavos: b.actual, notes: b.notes ?? null,
});

export function projectRoutes({ db }: Deps) {
  const r = Router();

  r.get('/', requirePermission('projects.read'), async (req, res) => {
    const q = ProjectListQuery.parse(req.query);
    const rows = await db.project.findMany({
      where: {
        ...(q.status ? { status: q.status } : {}),
        ...(q.q ? { OR: [{ name: { contains: q.q, mode: 'insensitive' as const } }, { clientName: { contains: q.q, mode: 'insensitive' as const } }, { number: { contains: q.q, mode: 'insensitive' as const } }, { siteAddress: { contains: q.q, mode: 'insensitive' as const } }] } : {}),
      },
      orderBy: [{ startDate: { sort: 'desc', nulls: 'first' } }, { createdAt: 'desc' }],
      take: 200, // shortcut: no paging yet; add it when a business runs more than ~200 jobs
      include,
    });
    res.json(rows.map(view));
  });

  // Names only, so project managers can pick a crew without access to employee records.
  r.get('/crew-options', requirePermission('projects.manage'), async (_req, res) => {
    const people = await db.employee.findMany({ where: { employmentStatus: { in: ['ACTIVE', 'PROBATION'] } }, orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }], select: { id: true, firstName: true, lastName: true } });
    res.json(people.map((e) => ({ id: e.id, name: `${e.firstName} ${e.lastName}` })));
  });

  r.get('/:id', requirePermission('projects.read'), async (req, res) => {
    const p = await db.project.findUnique({ where: { id: Id.parse(req.params.id) }, include });
    if (!p) throw AppError.notFound('Project not found');
    res.json(view(p));
  });

  r.post('/', requirePermission('projects.manage'), async (req, res) => {
    const b = ProjectInput.parse(req.body);
    const p = await db.$transaction(async (tx) => {
      const crew = await checkCrew(tx, b.crew);
      const created = await tx.project.create({ data: { ...fields(b), number: await nextNumber(tx), crew: { create: crew.map((employeeId) => ({ employeeId })) } }, include });
      await audit(tx, req, res, { action: 'project.create', entityType: 'Project', entityId: created.id, after: { ...fields(b), crew } });
      return created;
    });
    res.status(201).json(view(p));
  });

  r.post('/from-quotation', requirePermission('projects.manage'), async (req, res) => {
    const { quotationId } = ProjectFromQuotation.parse(req.body);
    const p = await db.$transaction(async (tx) => {
      const q = await tx.quotation.findUnique({ where: { id: quotationId }, include: { project: { select: { id: true } } } });
      if (!q) throw AppError.notFound('Quotation not found');
      if (q.status !== 'WON') throw AppError.conflict('Only an accepted quotation can become a project.');
      if (q.project) throw AppError.conflict('This quotation already has a project.');
      const created = await tx.project.create({
        data: { number: await nextNumber(tx), name: `${q.name}: ${q.services.join(', ')}`.slice(0, 120), clientName: q.name, customerId: q.customerId, siteAddress: q.projectLocation ?? 'To be confirmed', quotationId: q.id },
        include,
      });
      await audit(tx, req, res, { action: 'project.create', entityType: 'Project', entityId: created.id, after: { quotationId: q.id, number: created.number } });
      return created;
    }).catch((err: unknown) => {
      // Two people converting the same quotation at once: the unique quotationId lets only one through.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw AppError.conflict('This quotation already has a project.');
      throw err;
    });
    res.status(201).json(view(p));
  });

  r.put('/:id', requirePermission('projects.manage'), async (req, res) => {
    const id = Id.parse(req.params.id);
    const b = ProjectInput.parse(req.body);
    const p = await db.$transaction(async (tx) => {
      const before = await tx.project.findUnique({ where: { id }, include: { crew: { select: { employeeId: true } } } });
      if (!before) throw AppError.notFound('Project not found');
      const crew = await checkCrew(tx, b.crew);
      await tx.projectCrew.deleteMany({ where: { projectId: id } });
      const after = await tx.project.update({ where: { id }, data: { ...fields(b), crew: { create: crew.map((employeeId) => ({ employeeId })) } }, include });
      const { crew: oldCrew, ...rest } = before;
      await audit(tx, req, res, { action: 'project.update', entityType: 'Project', entityId: id, before: { ...rest, crew: oldCrew.map((c) => c.employeeId) }, after: { ...fields(b), crew } });
      return after;
    });
    res.json(view(p));
  });

  return r;
}
