import { api } from '@greenscape/auth/api';
import { PageHeader } from '@greenscape/ui/layout/dashboard';
import { z } from '@greenscape/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { tabClass } from '@/lib/format';
import { manilaToday } from '@/lib/hr';
import { can, getStaff } from '@/lib/session';

export const metadata: Metadata = { title: 'Calendar' };
export const dynamic = 'force-dynamic';

// Mirrors apps/api/src/modules/calendar/routes.ts.
const Event = z.object({ kind: z.enum(['project', 'leave', 'delivery']), id: z.string(), title: z.string(), start: z.string(), end: z.string(), href: z.string() });
const Shift = z.object({ employeeId: z.string(), name: z.string(), start: z.string(), end: z.string(), minutes: z.number() });
const Calendar = z.object({ events: z.array(Event), roster: z.record(z.string(), z.array(Shift)).nullable() });
type Ev = z.infer<typeof Event>;

const KIND = { project: { label: 'Project', tone: 'green' }, leave: { label: 'Leave', tone: 'orange' }, delivery: { label: 'Delivery', tone: 'blue' } } as const;
const add = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const weekday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
const fmt = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-PH', { ...o, timeZone: 'UTC' });
const on = (events: Ev[], d: string) => events.filter((e) => e.start <= d && e.end >= d);
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function Chip({ e }: { e: Ev }) {
  return (
    <Link href={e.href} className={`tone-${KIND[e.kind].tone} block truncate rounded-md bg-(--tone-soft) px-1.5 py-0.5 text-xs text-(--tone-ink) no-underline`} title={e.title}>
      {e.title}
    </Link>
  );
}

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ view?: string; date?: string }> }) {
  const me = await getStaff();
  if (!me || !can(me, 'calendar.read')) redirect('/');
  const sp = await searchParams;
  const view = sp.view === 'week' ? 'week' : 'month';
  const today = manilaToday();
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) && !Number.isNaN(Date.parse(sp.date)) ? sp.date : today;

  // Month: whole Sunday-first weeks around the month. Week: Sunday to Saturday around the date.
  const first = `${date.slice(0, 7)}-01`;
  const lastOfMonth = add(`${add(first, 32).slice(0, 7)}-01`, -1);
  const from = view === 'month' ? add(first, -weekday(first)) : add(date, -weekday(date));
  const to = view === 'month' ? add(lastOfMonth, 6 - weekday(lastOfMonth)) : add(from, 6);
  const days = Array.from({ length: (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1 }, (_, i) => add(from, i));
  const cal = await api(`/v1/calendar?${new URLSearchParams({ from, to })}`, Calendar);

  const prev = view === 'month' ? `${add(first, -1).slice(0, 7)}-01` : add(date, -7);
  const next = view === 'month' ? `${add(lastOfMonth, 1)}` : add(date, 7);
  const href = (v: string, d: string) => `/calendar?${new URLSearchParams({ view: v, date: d })}`;
  const title = view === 'month' ? fmt(first, { month: 'long', year: 'numeric' }) : `${fmt(from, { day: 'numeric', month: 'short' })} to ${fmt(to, { day: 'numeric', month: 'short', year: 'numeric' })}`;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Calendar" description="Projects, approved leave, deliveries and who is on shift. Read-only: change each in its own page." />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Link href={href(view, prev)} aria-label={view === 'month' ? 'Previous month' : 'Previous week'} className="grid size-10 place-items-center rounded-full border border-rule no-underline hover:bg-paper-2">‹</Link>
          <Link href={href(view, next)} aria-label={view === 'month' ? 'Next month' : 'Next week'} className="grid size-10 place-items-center rounded-full border border-rule no-underline hover:bg-paper-2">›</Link>
          <h3 className="text-lg font-semibold" aria-live="polite">{title}</h3>
        </div>
        <nav aria-label="View" className="flex gap-1 border-b border-rule">
          <Link href={href(view, today)} className={tabClass}>Today</Link>
          <Link href={href('month', date)} className={tabClass} aria-current={view === 'month' ? 'page' : undefined}>Month</Link>
          <Link href={href('week', date)} className={tabClass} aria-current={view === 'week' ? 'page' : undefined}>Week</Link>
        </nav>
      </div>
      <ul className="flex flex-wrap gap-3 text-xs text-ink-2" aria-label="Legend">
        {Object.values(KIND).map((k) => <li key={k.label} className="flex items-center gap-1.5"><span aria-hidden className={`tone-${k.tone} size-2.5 rounded-full bg-(--tone)`} />{k.label}</li>)}
        {cal.roster && <li className="flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-full bg-rule-strong" />On shift (count)</li>}
      </ul>

      {view === 'month' ? (
        <div className="overflow-hidden rounded-2xl border border-rule bg-paper-3" data-testid="calendar-month">
          <div className="grid grid-cols-7 border-b border-rule text-center text-xs font-medium text-muted" aria-hidden>
            {WEEKDAYS.map((w) => <span key={w} className="py-2">{w}</span>)}
          </div>
          <ol className="grid grid-cols-7">
            {days.map((d) => {
              const evs = on(cal.events, d);
              const shifts = cal.roster?.[d]?.length ?? 0;
              const label = `${fmt(d, { weekday: 'long', day: 'numeric', month: 'long' })}: ${evs.length} item${evs.length === 1 ? '' : 's'}${cal.roster ? `, ${shifts} on shift` : ''}`;
              return (
                <li key={d} className={`flex min-h-20 flex-col gap-1 border-r border-b border-rule p-1 sm:min-h-28 sm:p-1.5 [&:nth-child(7n)]:border-r-0 ${d.slice(0, 7) !== first.slice(0, 7) ? 'bg-paper-2/60 text-muted' : ''}`}>
                  <Link href={href('week', d)} aria-label={label} className={`tabular self-start rounded-full px-1.5 text-xs font-semibold no-underline ${d === today ? 'bg-signal text-signal-ink' : 'text-ink'}`}>{Number(d.slice(8))}</Link>
                  {/* Phones get coloured dots; wider screens get titles. */}
                  <span className="flex flex-wrap gap-0.5 sm:hidden" aria-hidden>
                    {evs.slice(0, 6).map((e) => <span key={e.kind + e.id} className={`tone-${KIND[e.kind].tone} size-1.5 rounded-full bg-(--tone)`} />)}
                  </span>
                  <span className="hidden flex-col gap-0.5 sm:flex">
                    {evs.slice(0, 3).map((e) => <Chip key={e.kind + e.id} e={e} />)}
                    {evs.length > 3 && <Link href={href('week', d)} className="text-xs text-muted no-underline">+{evs.length - 3} more</Link>}
                  </span>
                  {shifts > 0 && <span className="tabular mt-auto text-[0.6875rem] text-muted"><span className="sm:hidden">{shifts}</span><span className="hidden sm:inline">{shifts} on shift</span></span>}
                </li>
              );
            })}
          </ol>
        </div>
      ) : (
        <ol className="grid gap-3 lg:grid-cols-7" data-testid="calendar-week">
          {days.map((d) => {
            const evs = on(cal.events, d);
            const shifts = cal.roster?.[d] ?? [];
            return (
              <li key={d} className={`flex flex-col gap-2 rounded-2xl border bg-paper-3 p-3 ${d === today ? 'border-signal' : 'border-rule'}`}>
                <h4 className="text-sm font-semibold">{fmt(d, { weekday: 'short', day: 'numeric', month: 'short' })}</h4>
                {evs.length === 0 && shifts.length === 0 && <p className="text-xs text-muted">Nothing scheduled</p>}
                {evs.map((e) => <Chip key={e.kind + e.id} e={e} />)}
                {shifts.length > 0 && (
                  <details className="text-xs" open={shifts.length <= 4}>
                    <summary className="cursor-pointer text-muted">{shifts.length} on shift</summary>
                    <ul className="mt-1 flex flex-col gap-0.5">
                      {shifts.map((s) => <li key={s.employeeId + s.start} className="flex justify-between gap-2"><span className="truncate">{s.name}</span><span className="tabular shrink-0 text-muted">{s.start}–{s.end}</span></li>)}
                    </ul>
                  </details>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
