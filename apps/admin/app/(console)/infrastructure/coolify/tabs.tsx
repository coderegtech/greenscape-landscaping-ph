// One server component per tab. Everything comes from our API; nothing here talks to Coolify.
import { api } from '@greenscape/auth/api';
import { EmptyState } from '@greenscape/ui/components/empty-state';
import { Panel, StatCard, StatusPill } from '@greenscape/ui/layout/dashboard';
import {
  CoolifyDeploymentPage, CoolifyHistory, CoolifyLogs, type CoolifyDeployment, type CoolifyResource, type CoolifySnapshot,
} from '@greenscape/validation';
import { Activity, AppWindow, CircleCheck, CirclePlay, CircleStop, CircleX, ScrollText, Server } from 'lucide-react';
import Link from 'next/link';
import { DailyBars } from '@/components/sales-chart';
import { when } from '@/lib/format';
import { DeployStatus, Health, List, Status, Unavailable, percent } from './parts';

const BASE = '/infrastructure/coolify';
export type Search = { tab?: string; q?: string; status?: string; app?: string; page?: string; log?: string; r?: string; lines?: string };
const field = 'h-10 border border-rule-strong bg-paper-3 px-3 text-sm text-ink';
const apply = 'h-10 rounded-pill border-[1.5px] border-signal px-4 text-sm font-bold text-signal';
const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' });
const matches = (q: string | undefined, ...fields: (string | null)[]) => !q || fields.some((f) => f?.toLowerCase().includes(q.toLowerCase()));
const where = (r: { project: string | null; environment: string | null }) => (r.project ? `${r.project} · ${r.environment}` : <Unavailable />);
const running = (items: { status: { state: string } }[]) => items.filter((i) => i.status.state === 'running').length;
const stopped = (items: { status: { state: string } }[]) => items.filter((i) => i.status.state === 'exited' || i.status.state === 'stopped').length;

function SearchBox({ tab, q, label }: { tab: string; q?: string; label: string }) {
  return (
    <form method="get" role="search" className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="tab" value={tab} />
      <label className="flex flex-col gap-1 text-xs text-muted">{label}<input name="q" defaultValue={q} className={`${field} w-64`} /></label>
      <button type="submit" className={apply}>Search</button>
    </form>
  );
}

const HEALTH = { healthy: ['green', 'Healthy'], degraded: ['orange', 'Needs attention'], down: ['red', 'Down'], unknown: ['gray', 'Unknown'] } as const;

export function OverviewTab({ data }: { data: CoolifySnapshot }) {
  const apps = data.applications;
  const s = data.deploymentStats;
  const [tone, label] = HEALTH[data.health];
  return (
    <>
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatCard label="Servers" tone="blue" icon={<Server />} value={data.servers ? data.servers.length : <Unavailable />} note={data.servers && `${data.servers.filter((x) => x.online).length} online`} href={`${BASE}?tab=servers`} />
        <StatCard label="Applications" tone="purple" icon={<AppWindow />} index={1} value={apps ? apps.length : <Unavailable />} href={`${BASE}?tab=applications`} />
        <StatCard label="Running apps" tone="green" icon={<CirclePlay />} index={2} value={apps ? running(apps) : <Unavailable />} />
        <StatCard label="Stopped apps" tone="gray" icon={<CircleStop />} index={3} value={apps ? stopped(apps) : <Unavailable />} />
        <StatCard label="Successful deployments" tone="green" icon={<CircleCheck />} index={4} value={s.succeeded} note={`last ${s.days} days${s.active ? `, ${s.active} in progress` : ''}`} href={`${BASE}?tab=deployments&status=finished`} />
        <StatCard label="Failed deployments" tone="red" icon={<CircleX />} index={5} value={s.failed} note={`last ${s.days} days${s.cancelled ? `, ${s.cancelled} cancelled` : ''}`} href={`${BASE}?tab=deployments&status=failed`} />
      </ul>
      <Panel id="infra-health" title="Infrastructure health" tone={tone} icon={<Activity />} index={6}>
        <div className="flex flex-col gap-3">
          <StatusPill tone={tone}>{label}</StatusPill>
          {data.issues.length ? (
            <ul className="flex flex-col text-sm">{data.issues.map((i) => <li key={i} className="border-t border-rule py-1.5">{i}</li>)}</ul>
          ) : <p className="text-sm text-ink-2">No problems reported by Coolify.</p>}
        </div>
      </Panel>
    </>
  );
}

export async function ServersTab({ data }: { data: CoolifySnapshot }) {
  const history = await api('/v1/admin/coolify/history?hours=24', CoolifyHistory);
  return (
    <>
      <List
        label="Servers" empty="Coolify has no servers yet." items={data.servers} id={(s) => s.uuid}
        head={['Server', 'Address', 'Status', 'Resources running', 'CPU', 'Memory', 'Disk', 'Network', 'Reachable, 24 h']}
        row={(s) => [
          <span key="n" className="font-medium">{s.name}</span>,
          <span key="ip" className="font-mono text-xs">{s.ip ?? <Unavailable />}</span>,
          s.online === null ? <Unavailable key="s" /> : <StatusPill key="s" tone={s.online ? 'green' : 'red'}>{s.online ? 'online' : 'offline'}</StatusPill>,
          s.resources ? `${s.resources.running} of ${s.resources.total}` : <Unavailable key="r" />,
          s.metrics.cpuPercent === null ? <Unavailable key="c" /> : `${s.metrics.cpuPercent}%`,
          s.metrics.memoryPercent === null ? <Unavailable key="m" /> : `${s.metrics.memoryPercent}%`,
          s.metrics.diskPercent === null ? <Unavailable key="d" /> : `${s.metrics.diskPercent}%`,
          s.metrics.networkBytesPerSec === null ? <Unavailable key="w" /> : `${s.metrics.networkBytesPerSec} B/s`,
          percent(s.availability),
        ]}
      />
      <p className="text-xs text-muted">Coolify’s API does not report CPU, memory, disk or network use, so there is nothing to show or chart for them. The charts below come from this console’s own checks.</p>
      {data.servers?.map((server) => {
        const points = history.points.flatMap((p) => (p.servers[server.uuid] ? [{ at: p.at, ...p.servers[server.uuid]! }] : []));
        const dates = points.map((p) => p.at);
        return (
          <Panel key={server.uuid} id={`server-${server.uuid}`} title={`${server.name}: last 24 hours`}>
            <div className="grid gap-6 md:grid-cols-2">
              <DailyBars
                title="Resources running" total={server.resources ? `${server.resources.running} now` : ''} empty="No history yet." tick={clock} tone="blue"
                format={(v) => String(v)} head={['Time', 'Running', 'Stopped']} row={(i) => [String(points[i]!.running), String(points[i]!.stopped)]}
                bars={points.map((p, i) => ({ date: dates[i]!, value: p.running, label: `${clock(p.at)}: ${p.running} running, ${p.stopped} stopped` }))}
              />
              <DailyBars
                title="Checks that found it reachable" total={server.availability === null ? '' : `${Math.round(server.availability * 100)}%`} empty="Not reachable in any check, or no history yet." tick={clock}
                format={(v) => `${v}%`} head={['Time', 'Reachable']} row={(i) => [`${Math.round(points[i]!.online * 100)}%`]}
                bars={points.map((p, i) => ({ date: dates[i]!, value: Math.round(p.online * 100), label: `${clock(p.at)}: ${Math.round(p.online * 100)}% reachable` }))}
              />
            </div>
          </Panel>
        );
      })}
    </>
  );
}

export function ApplicationsTab({ data, search }: { data: CoolifySnapshot; search: Search }) {
  const items = data.applications?.filter((a) => matches(search.q, a.name, a.project, a.environment, a.server, a.status.state)) ?? null;
  return (
    <>
      <SearchBox tab="applications" q={search.q} label="Name, project, environment, server or status" />
      <List
        label="Applications" empty={search.q ? 'No application matches.' : 'Coolify has no applications yet.'} items={items} id={(a) => a.uuid}
        head={['Application', 'Project · environment', 'Server', 'Status', 'Container health', 'Last deployment', 'Availability, 24 h', 'Logs']}
        row={(a) => [
          <span key="n" className="flex flex-col"><span className="font-medium">{a.name}</span>{a.branch && <span className="text-xs text-muted">{a.branch}</span>}</span>,
          where(a),
          a.server ?? <Unavailable key="s" />,
          <Status key="st" status={a.status} />,
          <Health key="h" status={a.status} />,
          a.lastDeployment ? (
            <Link key="d" href={`${BASE}?tab=deployments&app=${a.uuid}`} className="flex flex-col gap-0.5 no-underline">
              <DeployStatus status={a.lastDeployment.status} />
              {a.lastDeployment.createdAt && <span className="text-xs text-muted">{when(a.lastDeployment.createdAt)}</span>}
            </Link>
          ) : <span key="d" className="text-muted">None seen</span>,
          percent(a.availability),
          <Link key="l" href={`${BASE}?tab=logs&r=application:${a.uuid}`}>View</Link>,
        ]}
      />
    </>
  );
}

export function ResourcesTab({ data, search }: { data: CoolifySnapshot; search: Search }) {
  const items = data.resources?.filter((r) => matches(search.q, r.name, r.type, r.project, r.environment, r.server, r.status.state)) ?? null;
  return (
    <>
      <SearchBox tab="resources" q={search.q} label="Name, type, project, server or status" />
      <List
        label="Databases and services" empty={search.q ? 'Nothing matches.' : 'Coolify has no databases or services yet.'} items={items} id={(r) => r.uuid}
        head={['Name', 'Kind', 'Project · environment', 'Server', 'Status', 'Container health', 'Containers', 'CPU / memory', 'Logs']}
        row={(r) => [
          <span key="n" className="font-medium">{r.name}</span>,
          <span key="k" className="flex flex-col"><span className="capitalize">{r.kind}</span>{r.type && <span className="text-xs text-muted">{r.type}</span>}</span>,
          where(r),
          r.server ?? <Unavailable key="s" />,
          <Status key="st" status={r.status} />,
          <Health key="h" status={r.status} />,
          r.containers.length ? (
            <ul key="c" className="flex flex-col gap-1">
              {r.containers.map((c) => (
                <li key={c.uuid} className="flex items-center gap-2"><Status status={c.status} /><Link href={`${BASE}?tab=logs&r=service:${r.uuid}:${c.uuid}`}>{c.name}</Link></li>
              ))}
            </ul>
          ) : <span key="c" className="text-muted">{r.kind === 'database' ? 'Single container' : 'None listed'}</span>,
          <Unavailable key="u" />,
          <Link key="l" href={`${BASE}?tab=logs&r=${r.kind}:${r.uuid}`}>View</Link>,
        ]}
      />
    </>
  );
}

const STATUSES = [['', 'Any status'], ['finished', 'Succeeded'], ['failed', 'Failed'], ['in_progress', 'In progress'], ['queued', 'Queued'], ['cancelled-by-user', 'Cancelled'], ['skipped', 'Skipped']] as const;

function duration(d: CoolifyDeployment) {
  if (!d.createdAt || !d.finishedAt) return null;
  const s = Math.max(0, Math.round((Date.parse(d.finishedAt) - Date.parse(d.createdAt)) / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
}

function LogView({ logs }: { logs: CoolifyLogs }) {
  if (!logs.available) return <EmptyState icon={<ScrollText />} title="Logs are not available" description={logs.reason ?? undefined} />;
  if (!logs.lines.length) return <EmptyState icon={<ScrollText />} title={logs.total ? 'No lines match your search.' : 'The log is empty.'} />;
  return (
    <div className="flex flex-col gap-2">
      <p className="tabular text-xs text-muted">{logs.lines.length} of {logs.total} lines. Passwords and tokens are masked.</p>
      <pre role="region" tabIndex={0} aria-label="Log output" className="max-h-[32rem] overflow-auto rounded-card border border-rule bg-paper-3 p-3 text-xs whitespace-pre-wrap">{logs.lines.join('\n')}</pre>
    </div>
  );
}

export async function DeploymentsTab({ data, search }: { data: CoolifySnapshot; search: Search }) {
  const status = STATUSES.some(([v]) => v && v === search.status) ? search.status! : '';
  const page = Math.max(1, Math.min(500, Number(search.page) || 1));
  const filters = { tab: 'deployments', ...(status ? { status } : {}), ...(search.app ? { app: search.app } : {}) };
  const query = new URLSearchParams({ page: String(page), ...(status ? { status } : {}), ...(search.app ? { application: search.app } : {}) });
  const [r, logs] = await Promise.all([
    api(`/v1/admin/coolify/deployments?${query}`, CoolifyDeploymentPage),
    search.log ? api(`/v1/admin/coolify/deployments/${encodeURIComponent(search.log)}/logs`, CoolifyLogs) : null,
  ]);
  const pages = Math.max(1, Math.ceil(r.total / r.pageSize));
  const link = (extra: Record<string, string>) => `${BASE}?${new URLSearchParams({ ...filters, page: String(page), ...extra })}`;
  return (
    <>
      <form method="get" className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="tab" value="deployments" />
        <label className="flex flex-col gap-1 text-xs text-muted">Application
          <select name="app" defaultValue={search.app ?? ''} className={`${field} w-56`}>
            <option value="">All applications</option>
            {data.applications?.map((a) => <option key={a.uuid} value={a.uuid}>{a.name}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">Status
          <select name="status" defaultValue={status} className={`${field} w-40`}>{STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </label>
        <button type="submit" className={apply}>Show</button>
      </form>
      {logs && (
        <section aria-labelledby="build-log" className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3">
            <h3 id="build-log" className="text-lg">Deployment log</h3>
            <Link href={link({})} className="text-sm">Close</Link>
          </div>
          <LogView logs={logs} />
        </section>
      )}
      <List
        label="Deployments" empty="No deployments seen yet." items={r.items} id={(d) => d.uuid}
        head={['Started', 'Application', 'Result', 'Duration', 'Commit', 'Server', 'Log']}
        row={(d) => [
          d.createdAt ? <span key="t" className="tabular">{when(d.createdAt)}</span> : <Unavailable key="t" />,
          <span key="a" className="font-medium">{d.appName ?? <Unavailable />}</span>,
          <span key="s" className="flex items-center gap-2"><DeployStatus status={d.status} />{d.rollback && <span className="text-xs text-muted">rollback</span>}{d.restartOnly && <span className="text-xs text-muted">restart</span>}</span>,
          duration(d) ?? <Unavailable key="du" />,
          d.commit ? <span key="c" className="flex max-w-xs flex-col"><span className="font-mono text-xs">{d.commit.slice(0, 7)}</span>{d.commitMessage && <span className="truncate text-xs text-muted" title={d.commitMessage}>{d.commitMessage}</span>}</span> : <Unavailable key="c" />,
          d.serverName ?? <Unavailable key="sv" />,
          <Link key="l" href={link({ log: d.uuid })}>View</Link>,
        ]}
      />
      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center gap-3 text-sm">
          {page > 1 && <Link href={link({ page: String(page - 1) })}>Previous</Link>}
          <span className="tabular text-muted">Page {page} of {pages}</span>
          {page < pages && <Link href={link({ page: String(page + 1) })}>Next</Link>}
        </nav>
      )}
    </>
  );
}

/** What can be picked on the logs tab: "kind:uuid" or "service:uuid:container". */
function targets(data: CoolifySnapshot) {
  const resource = (r: CoolifyResource) => (r.containers.length
    ? r.containers.map((c) => ({ value: `service:${r.uuid}:${c.uuid}`, label: `${r.name} / ${c.name} (service)` }))
    : [{ value: `${r.kind}:${r.uuid}`, label: `${r.name} (${r.kind})` }]);
  return [
    ...(data.applications ?? []).map((a) => ({ value: `application:${a.uuid}`, label: `${a.name} (application)` })),
    ...(data.resources ?? []).flatMap(resource),
  ];
}

const LINES = ['100', '200', '500', '2000'];

export async function LogsTab({ data, search }: { data: CoolifySnapshot; search: Search }) {
  const options = targets(data);
  const picked = options.find((o) => o.value === search.r);
  const lines = LINES.includes(search.lines ?? '') ? search.lines! : '200';
  let logs: CoolifyLogs | null = null;
  if (picked) {
    const [kind, uuid, container] = picked.value.split(':') as [string, string, string?];
    const query = new URLSearchParams({ lines, ...(search.q ? { q: search.q } : {}), ...(container ? { container } : {}) });
    logs = await api(`/v1/admin/coolify/logs/${kind}/${uuid}?${query}`, CoolifyLogs);
  }
  if (!options.length) return <EmptyState icon={<ScrollText />} title="There is nothing to read logs from yet." />;
  return (
    <>
      <form method="get" role="search" className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="tab" value="logs" />
        <label className="flex flex-col gap-1 text-xs text-muted">Resource
          <select name="r" defaultValue={picked?.value ?? ''} required className={`${field} w-64 max-w-full`}>
            <option value="" disabled>Choose one</option>
            {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">Last lines
          <select name="lines" defaultValue={lines} className={`${field} w-28`}>{LINES.map((l) => <option key={l}>{l}</option>)}</select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">Contains<input name="q" defaultValue={search.q} className={`${field} w-48`} /></label>
        <button type="submit" className={apply}>Show logs</button>
      </form>
      {logs ? <LogView logs={logs} /> : <EmptyState icon={<ScrollText />} title="Choose a resource to read its logs." />}
    </>
  );
}
