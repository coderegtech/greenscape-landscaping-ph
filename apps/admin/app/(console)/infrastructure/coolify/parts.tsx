// Small pieces shared by the monitoring tabs. Server components.
import { EmptyState } from '@greenscape/ui/components/empty-state';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@greenscape/ui/components/table';
import { StatusPill, type Tone } from '@greenscape/ui/layout/dashboard';
import type { CoolifyStatus } from '@greenscape/validation';
import { Inbox } from 'lucide-react';
import type { ReactNode } from 'react';

/** Something Coolify does not tell us. Never shown as zero. */
export const Unavailable = () => <span className="text-muted" title="Coolify does not provide this">Not available</span>;
export const percent = (ratio: number | null) => (ratio === null ? <Unavailable /> : `${(ratio * 100).toFixed(ratio === 0 || ratio === 1 ? 0 : 1)}%`);

const STATE_TONE: Record<string, Tone> = { running: 'green', exited: 'red', stopped: 'red', degraded: 'orange', restarting: 'orange', starting: 'blue', paused: 'gray' };
export function Status({ status }: { status: CoolifyStatus }) {
  return <StatusPill tone={STATE_TONE[status.state] ?? 'gray'}>{status.state}</StatusPill>;
}
export function Health({ status }: { status: CoolifyStatus }) {
  if (!status.health || status.state !== 'running') return <Unavailable />;
  return <StatusPill tone={status.health === 'healthy' ? 'green' : 'orange'}>{status.health}</StatusPill>;
}

const DEPLOY_TONE: Record<string, Tone> = { finished: 'green', failed: 'red', in_progress: 'blue' };
export function DeployStatus({ status }: { status: string }) {
  return <StatusPill tone={DEPLOY_TONE[status] ?? 'gray'}>{status === 'finished' ? 'succeeded' : status.replaceAll(/[_-]/g, ' ')}</StatusPill>;
}

/** The design system's table, with the empty and "not allowed to read" states every list needs. */
export function List<T>({ label, items, empty, head, row, id }: { label: string; items: T[] | null; empty: string; head: string[]; row: (item: T) => ReactNode[]; id: (item: T) => string }) {
  if (items === null) return <EmptyState icon={<Inbox />} title={`${label} are not available`} description="The API token is not allowed to read this list." />;
  if (!items.length) return <EmptyState icon={<Inbox />} title={empty} />;
  return (
    <div className="rounded-card border border-rule bg-paper-3 shadow-soft">
      <Table label={label}>
        <TableHeader>
          <TableRow>{head.map((h) => <TableHead key={h}>{h}</TableHead>)}</TableRow>
        </TableHeader>
        <TableBody>
          {items.map((item) => <TableRow key={id(item)}>{row(item).map((cell, i) => <TableCell key={head[i]}>{cell}</TableCell>)}</TableRow>)}
        </TableBody>
      </Table>
    </div>
  );
}
