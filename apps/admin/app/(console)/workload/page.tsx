import { api } from '@greenscape/auth/api';
import { EmptyState, PageHeader, StatusPill } from '@greenscape/ui/layout/dashboard';
import { z } from '@greenscape/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { can, getStaff } from '@/lib/session';

export const metadata: Metadata = { title: 'Workload' };
export const dynamic = 'force-dynamic';

// Mirrors apps/api/src/modules/workload/routes.ts.
const Week = z.object({
  from: z.string(), to: z.string(), maxHours: z.number(), maxProjects: z.number(),
  people: z.array(z.object({
    employeeId: z.string(), name: z.string(), position: z.string().nullable(), hours: z.number(), leaveDays: z.number(),
    projects: z.array(z.object({ id: z.string(), number: z.string(), name: z.string(), status: z.string() })),
    flag: z.enum(['over', 'under', 'unavailable']).nullable(),
  })),
});
const FLAG = { over: { label: 'Over capacity', tone: 'red' }, unavailable: { label: 'On a project, no hours', tone: 'orange' }, under: { label: 'No project', tone: 'blue' } } as const;
const ORDER = { over: 0, unavailable: 1, under: 2 } as const;
const add = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const fmt = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-PH', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export default async function WorkloadPage({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const me = await getStaff();
  if (!me || !can(me, 'employees.read')) redirect('/');
  const sp = await searchParams;
  const week = sp.week && /^\d{4}-\d{2}-\d{2}$/.test(sp.week) ? sp.week : undefined;
  const w = await api(`/v1/workload${week ? `?week=${week}` : ''}`, Week);
  const people = [...w.people].sort((a, b) => (a.flag ? ORDER[a.flag] : 9) - (b.flag ? ORDER[b.flag] : 9) || a.name.localeCompare(b.name));
  const count = (f: keyof typeof FLAG) => w.people.filter((p) => p.flag === f).length;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Workload" description={`Scheduled hours (minus approved leave) and projects per person. Over capacity means more than ${w.maxHours} hours or more than ${w.maxProjects} projects in the week.`} />
      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/workload?week=${add(w.from, -7)}`} aria-label="Previous week" className="grid size-10 place-items-center rounded-full border border-rule no-underline hover:bg-paper-2">‹</Link>
        <Link href={`/workload?week=${add(w.from, 7)}`} aria-label="Next week" className="grid size-10 place-items-center rounded-full border border-rule no-underline hover:bg-paper-2">›</Link>
        <h3 className="text-lg font-semibold">{fmt(w.from)} to {fmt(w.to)}</h3>
        <Link href="/workload" className="ml-auto text-sm">This week</Link>
      </div>
      <ul className="flex flex-wrap gap-2" aria-label="Flags this week">
        {(Object.keys(FLAG) as (keyof typeof FLAG)[]).map((f) => <li key={f}><StatusPill tone={FLAG[f].tone}>{FLAG[f].label}: {count(f)}</StatusPill></li>)}
      </ul>
      {people.length ? (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3" data-testid="workload">
          {people.map((p) => (
            <li key={p.employeeId} className={`flex flex-col gap-2 rounded-2xl border bg-paper-3 p-4 ${p.flag === 'over' ? 'border-danger' : 'border-rule'}`}>
              <span className="flex items-start justify-between gap-2">
                <span className="flex min-w-0 flex-col">
                  <Link href={`/employees/${p.employeeId}`} className="truncate font-semibold text-ink">{p.name}</Link>
                  {p.position && <span className="truncate text-xs text-muted">{p.position}</span>}
                </span>
                {p.flag && <StatusPill tone={FLAG[p.flag].tone}>{FLAG[p.flag].label}</StatusPill>}
              </span>
              <span className="tabular text-sm">
                <span className="font-semibold">{p.hours} h</span>{' '}
                <span className="text-muted">of {w.maxHours}{p.leaveDays ? `, ${p.leaveDays} day${p.leaveDays === 1 ? '' : 's'} leave` : ''}</span>
              </span>
              <span className="h-2 overflow-clip rounded-pill bg-paper-2" aria-hidden>
                <span className={`block h-full ${p.hours > w.maxHours ? 'bg-danger' : 'bg-signal'}`} style={{ width: `${Math.min(100, (p.hours / w.maxHours) * 100)}%` }} />
              </span>
              {p.projects.length ? (
                <ul className="flex flex-wrap gap-1">
                  {p.projects.map((x) => (
                    <li key={x.id}>
                      <Link href={`/projects/${x.id}`} className="tone-green block max-w-56 truncate rounded-md bg-(--tone-soft) px-1.5 py-0.5 text-xs text-(--tone-ink) no-underline">{x.name}</Link>
                    </li>
                  ))}
                </ul>
              ) : <span className="text-xs text-muted">No project this week</span>}
            </li>
          ))}
        </ul>
      ) : <EmptyState variant="employees" title="No active employees">Add employees and work schedules to see their week.</EmptyState>}
    </div>
  );
}
