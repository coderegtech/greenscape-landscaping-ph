import { api } from '@greenscape/auth/api';
import { EmptyState } from '@greenscape/ui/components/empty-state';
import { TableSkeleton } from '@greenscape/ui/components/skeletons';
import { PageHeader, StatusPill } from '@greenscape/ui/layout/dashboard';
import { CoolifyOverview } from '@greenscape/validation';
import { Server } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { CoolifyRefresh } from '@/components/coolify-refresh';
import { tabClass, when } from '@/lib/format';
import { can, getStaff } from '@/lib/session';
import { ApplicationsTab, DeploymentsTab, LogsTab, OverviewTab, ResourcesTab, ServersTab, type Search } from './tabs';

export const metadata: Metadata = { title: 'Coolify monitoring' };
export const dynamic = 'force-dynamic';

const TABS = { overview: 'Overview', servers: 'Servers', applications: 'Applications', resources: 'Databases & services', deployments: 'Deployments', logs: 'Logs' } as const;
const VIEWS = { overview: OverviewTab, servers: ServersTab, applications: ApplicationsTab, resources: ResourcesTab, deployments: DeploymentsTab, logs: LogsTab };

export default async function CoolifyPage({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await getStaff();
  if (!me || !can(me, 'system.monitor')) redirect('/');
  const search = await searchParams;
  const tab = search.tab && search.tab in TABS ? (search.tab as keyof typeof TABS) : 'overview';
  // The first poll after a restart can take a while (it reads Coolify before answering).
  const o = await api('/v1/admin/coolify/overview', CoolifyOverview, { signal: AbortSignal.timeout(30_000) });
  const c = o.connection;
  const View = VIEWS[tab];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Coolify monitoring" description={o.configured ? `Read-only view of ${c.instance}${c.version ? ` · Coolify ${c.version}` : ''}` : 'Read-only view of your Coolify servers.'}>
        {o.configured && <CoolifyRefresh seconds={o.pollIntervalSec} />}
      </PageHeader>

      {!o.configured ? (
        <EmptyState icon={<Server />} title="Coolify is not connected" description="Set COOLIFY_BASE_URL and COOLIFY_API_TOKEN on the API server, then restart it. See docs/infrastructure/coolify.md." />
      ) : (
        <>
          <div role={c.error ? 'alert' : 'status'} className="flex flex-wrap items-center gap-3 text-sm" data-testid="coolify-connection">
            <StatusPill tone={c.ok ? 'green' : 'red'}>{c.ok ? 'Connected' : 'Not connected'}</StatusPill>
            <span className="text-ink-2">{c.lastSuccessAt ? `Last successful sync ${when(c.lastSuccessAt)}` : 'No successful sync yet'}</span>
            {c.error && <span className="text-danger">{c.error}{o.data && ' Showing the last data received.'}</span>}
          </div>

          <nav aria-label="Monitoring sections" className="flex flex-wrap border-b border-rule">
            {Object.entries(TABS).map(([key, label]) => (
              <Link key={key} href={key === 'overview' ? '/infrastructure/coolify' : `/infrastructure/coolify?tab=${key}`} aria-current={key === tab ? 'page' : undefined} className={tabClass}>{label}</Link>
            ))}
          </nav>

          {o.data ? (
            <Suspense key={tab} fallback={<TableSkeleton />}>
              <div className="flex flex-col gap-6"><View data={o.data} search={search} /></div>
            </Suspense>
          ) : <EmptyState icon={<Server />} title="No data yet" description="Nothing has been received from Coolify. It appears here after the first successful sync." />}
        </>
      )}
    </div>
  );
}
