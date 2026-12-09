import { ApiError, api } from '@greenscape/auth/api';
import { PageHeader, StatusPill } from '@greenscape/ui/layout/dashboard';
import { PROJECT_STATUSES, z } from '@greenscape/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ProjectForm } from '@/components/project-form';
import { peso } from '@/lib/format';
import { PROJECT_TONE, Project, day, pesosText } from '@/lib/projects';
import { can, getStaff } from '@/lib/session';

export const metadata: Metadata = { title: 'Project' };
export const dynamic = 'force-dynamic';

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await getStaff();
  if (!me || !can(me, 'projects.read')) redirect('/');
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const manage = can(me, 'projects.manage');
  const [p, people] = await Promise.all([
    api(`/v1/projects/${id}`, Project).catch((e) => { if (e instanceof ApiError && e.status === 404) notFound(); throw e; }),
    manage ? api('/v1/projects/crew-options', z.array(z.object({ id: z.string(), name: z.string() }))) : [],
  ]);
  const left = p.budgetCentavos - p.actualCentavos;

  return (
    <div className="flex flex-col gap-6">
      <Link href="/projects" className="text-sm">← All projects</Link>
      <PageHeader title={p.name} description={<span className="tabular">{p.number}{p.quotation && <> · from quotation <Link href={`/quotations/${p.quotation.id}`}>{p.quotation.number}</Link></>}</span>}>
        <StatusPill tone={PROJECT_TONE[p.status]}>{PROJECT_STATUSES[p.status]}</StatusPill>
      </PageHeader>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="project-figures">
        {[['Budget', peso(p.budgetCentavos / 100)], ['Actual', peso(p.actualCentavos / 100)], [left < 0 ? 'Over budget' : 'Remaining', peso(Math.abs(left) / 100)], ['Dates', `${day(p.startDate)} to ${day(p.endDate)}`]].map(([k, v]) => (
          <div key={k} className="flex flex-col gap-1 rounded-2xl border border-rule bg-paper-3 p-3">
            <dt className="text-xs text-muted">{k}</dt>
            <dd className={`tabular text-sm font-semibold ${k === 'Over budget' ? 'text-danger' : 'text-ink'}`}>{v}</dd>
          </div>
        ))}
      </dl>
      {manage ? (
        <ProjectForm
          people={people}
          initial={{ id: p.id, name: p.name, clientName: p.clientName, siteAddress: p.siteAddress, status: p.status, startDate: p.startDate ?? '', endDate: p.endDate ?? '', budget: pesosText(p.budgetCentavos), actual: pesosText(p.actualCentavos), notes: p.notes ?? '', crew: p.crew.map((c) => c.id) }}
        />
      ) : (
        <section className="flex flex-col gap-2 text-sm">
          <p><span className="text-muted">Client:</span> {p.clientName}</p>
          <p><span className="text-muted">Site:</span> {p.siteAddress}</p>
          <p><span className="text-muted">Crew:</span> {p.crew.map((c) => c.name).join(', ') || 'None assigned'}</p>
          {p.notes && <p className="whitespace-pre-wrap">{p.notes}</p>}
        </section>
      )}
    </div>
  );
}
