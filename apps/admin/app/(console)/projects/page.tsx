import { api } from '@greenscape/auth/api';
import { Button } from '@greenscape/ui/components/button';
import { EmptyState, PageHeader, StatusPill } from '@greenscape/ui/layout/dashboard';
import { PROJECT_STATUSES, z } from '@greenscape/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { peso, tabClass } from '@/lib/format';
import { PROJECT_TONE, Project, day } from '@/lib/projects';
import { can, getStaff } from '@/lib/session';

export const metadata: Metadata = { title: 'Projects' };
export const dynamic = 'force-dynamic';

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<{ status?: string; q?: string }> }) {
  const me = await getStaff();
  if (!me || !can(me, 'projects.read')) redirect('/');
  const sp = await searchParams;
  const status = (Object.keys(PROJECT_STATUSES) as (keyof typeof PROJECT_STATUSES)[]).find((s) => s === sp.status);
  const projects = await api(`/v1/projects?${new URLSearchParams({ ...(status ? { status } : {}), ...(sp.q ? { q: sp.q } : {}) })}`, z.array(Project));
  const link = (s?: string) => `/projects?${new URLSearchParams(Object.entries({ status: s, q: sp.q }).filter(([, v]) => v) as [string, string][])}`;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Projects" description="Landscaping jobs: site, dates, crew and budget against actual cost.">
        {can(me, 'projects.manage') && <Button asChild size="sm"><Link href="/projects/new">New project</Link></Button>}
      </PageHeader>
      <form method="get" className="flex gap-2" role="search">
        {status && <input type="hidden" name="status" value={status} />}
        <label htmlFor="q" className="sr-only">Search projects</label>
        <input id="q" name="q" defaultValue={sp.q} placeholder="Name, client, number, site" className="h-10 min-w-0 flex-1 border border-rule-strong bg-paper-3 px-3 text-sm sm:max-w-80" />
        <button type="submit" className="h-10 rounded-pill border-[1.5px] border-signal px-4 text-sm font-bold text-signal">Search</button>
      </form>
      <nav aria-label="Status" className="flex flex-wrap gap-1 border-b border-rule">
        <Link href={link()} className={tabClass} aria-current={!status ? 'page' : undefined}>All</Link>
        {Object.entries(PROJECT_STATUSES).map(([k, v]) => <Link key={k} href={link(k)} className={tabClass} aria-current={status === k ? 'page' : undefined}>{v}</Link>)}
      </nav>
      {projects.length ? (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3" data-testid="projects">
          {projects.map((p) => {
            const over = p.budgetCentavos > 0 && p.actualCentavos > p.budgetCentavos;
            return (
              <li key={p.id} className="relative flex flex-col gap-2 rounded-2xl border border-rule bg-paper-3 p-4 hover:bg-paper-2">
                <span className="flex items-center justify-between gap-2">
                  <span className="tabular text-xs text-muted">{p.number}</span>
                  <StatusPill tone={PROJECT_TONE[p.status]}>{PROJECT_STATUSES[p.status]}</StatusPill>
                </span>
                <Link href={`/projects/${p.id}`} className="font-semibold text-ink no-underline after:absolute after:inset-0">{p.name}</Link>
                <span className="truncate text-sm text-ink-2">{p.clientName}, {p.siteAddress}</span>
                <span className="text-xs text-muted">{day(p.startDate)} to {day(p.endDate)} · {p.crew.length} crew</span>
                <span className={`tabular text-sm ${over ? 'font-semibold text-danger' : 'text-ink'}`}>{peso(p.actualCentavos / 100)} of {peso(p.budgetCentavos / 100)}{over ? ' (over budget)' : ''}</span>
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState variant="projects" title="No projects here">{can(me, 'projects.manage') ? 'Create one, or open an accepted quotation and turn it into a project.' : 'Projects appear here once they are created.'}</EmptyState>
      )}
    </div>
  );
}
