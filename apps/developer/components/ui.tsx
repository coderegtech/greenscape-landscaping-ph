import { Button } from '@greenscape/ui/components/button';
import Link from 'next/link';

export const when = (iso: string) => new Date(iso).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila' });
export const FIELD = 'h-10 rounded-lg border border-rule bg-paper-3 px-3 text-sm';

export function Header({ title, lead, children }: { title: string; lead: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex flex-col gap-1">
        <h2 className="font-sans text-3xl font-bold">{title}</h2>
        <p className="text-sm text-muted">{lead}</p>
      </div>
      {children}
    </div>
  );
}

export function Card({ title, id, className = '', action, children }: { title: string; id: string; className?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className={`min-w-0 rounded-xl border border-rule bg-paper-3 ${className}`}>
      <div className="flex items-center justify-between gap-3 border-b border-rule px-4 py-3">
        <h3 id={id} className="max-w-none font-sans text-base font-bold">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

export const Pill = ({ ok, children }: { ok: boolean; children: React.ReactNode }) => (
  <span className={`shrink-0 rounded-pill px-2.5 py-0.5 text-xs font-semibold ${ok ? 'bg-(--ok-soft) text-(--ok)' : 'bg-(--bad-soft) text-(--bad)'}`}>● {children}</span>
);

export const Facts = ({ rows }: { rows: [string, string][] }) => (
  <dl className="divide-y divide-rule">
    {rows.map(([label, value]) => (
      <div key={label} className="flex flex-wrap justify-between gap-x-4 gap-y-1 px-4 py-2.5 text-sm">
        <dt className="text-muted">{label}</dt>
        <dd className="tabular min-w-0 font-semibold break-all">{value}</dd>
      </div>
    ))}
  </dl>
);

/** Previous/next links that keep the page's filters. */
export function Pager({ path, query, page, pageSize, total }: { path: string; query: Record<string, string | undefined>; page: number; pageSize: number; total: number }) {
  const link = (to: number) => `${path}?${new URLSearchParams({ ...Object.fromEntries(Object.entries(query).filter((e): e is [string, string] => !!e[1])), page: String(to) })}`;
  return (
    <div className="flex flex-wrap items-center justify-end gap-3 border-t border-rule px-4 py-3 text-sm">
      <span className="mr-auto text-muted">{total.toLocaleString('en-PH')} entries · page {page} of {Math.max(1, Math.ceil(total / pageSize))}</span>
      {page > 1 && <Button asChild variant="secondary"><Link href={link(page - 1)}>Previous</Link></Button>}
      {page * pageSize < total && <Button asChild variant="secondary"><Link href={link(page + 1)}>Next</Link></Button>}
    </div>
  );
}
