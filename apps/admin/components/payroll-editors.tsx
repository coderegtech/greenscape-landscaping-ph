'use client';
import { Button } from '@greenscape/ui/components/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@greenscape/ui/components/table';
import { toast } from '@greenscape/ui/components/sonner';
import { useRef, useState } from 'react';
import { setDeduction, setRate } from '@/app/(console)/payroll/actions';
import { type Unit, day, parseField, shown } from '@/lib/payroll';

const input = 'h-10 w-full border border-rule-strong bg-paper-3 px-3 text-sm text-ink aria-invalid:border-danger read-only:bg-paper-2';

/** Daily rate from a date. Typed in pesos; the API stores centavos. */
export function RateEditor({ employeeId, name, rate, today }: { employeeId: string; name: string; rate: string; today: string }) {
  const [f, setF] = useState({ rate, from: today });
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const res = await setRate(employeeId, f.rate, f.from);
        setBusy(false);
        if (!res.ok) return void toast.error(res.status === 400 ? 'Enter a daily rate in pesos and a date' : res.error);
        toast.success(`Rate saved for ${name}`);
      }}
    >
      <label className="flex w-32 flex-col gap-1 text-xs font-medium">Daily rate (₱)
        <input value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value })} inputMode="decimal" required placeholder="0.00" className={input} aria-label={`Daily rate for ${name}`} />
      </label>
      <label className="flex w-40 flex-col gap-1 text-xs font-medium">Starting
        <input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} required className={input} aria-label={`Rate for ${name} from`} />
      </label>
      <Button type="submit" size="sm" variant="secondary" loading={busy}>Save</Button>
    </form>
  );
}

// Deduction rules are stored in centavos and fractions (see DEDUCTION_CONFIGS); staff only ever see pesos and percents.
interface Spec { key: string; label: string; help: string; unit: Unit }
const FIELDS: Record<'sss' | 'philhealth' | 'pagibig', Spec[]> = {
  sss: [
    { key: 'rate', label: 'Employee share', unit: 'pct', help: 'Percent of the salary credit taken from the employee each month.' },
    { key: 'mscStep', label: 'Salary credit steps of', unit: 'peso', help: 'Monthly pay is rounded to the nearest multiple of this amount.' },
    { key: 'mscMin', label: 'Lowest salary credit', unit: 'peso', help: 'Anyone earning less pays as if they earned this.' },
    { key: 'mscMax', label: 'Highest salary credit', unit: 'peso', help: 'Anyone earning more pays as if they earned this.' },
  ],
  philhealth: [
    { key: 'rate', label: 'Premium rate', unit: 'pct', help: 'Total premium, as a percent of monthly pay.' },
    { key: 'employeeShare', label: 'Part paid by the employee', unit: 'pct', help: 'The rest is paid by the company. Usually 50%.' },
    { key: 'floor', label: 'Lowest monthly pay counted', unit: 'peso', help: 'Pay below this is counted as this amount.' },
    { key: 'ceiling', label: 'Highest monthly pay counted', unit: 'peso', help: 'Pay above this is counted as this amount.' },
  ],
  pagibig: [
    { key: 'rate', label: 'Employee rate', unit: 'pct', help: 'Percent of monthly pay taken from the employee.' },
    { key: 'lowRate', label: 'Rate for low earners', unit: 'pct', help: 'Used instead when monthly pay is at or below the amount below.' },
    { key: 'lowThreshold', label: 'Low earner limit', unit: 'peso', help: 'Monthly pay up to this amount uses the low earner rate.' },
    { key: 'cap', label: 'Most pay counted', unit: 'peso', help: 'The rate is applied to monthly pay up to this amount only.' },
  ],
};
const BRACKET = [
  { key: 'over', label: 'Taxable pay over', unit: 'peso' },
  { key: 'base', label: 'Fixed tax', unit: 'peso' },
  { key: 'rate', label: 'Plus % of pay above that', unit: 'pct' },
] as const;

function Amount({ id, unit, value, onChange, error, label, describedBy, readOnly }: { id: string; unit: Unit; value: string; onChange: (v: string) => void; error?: string; label?: string; describedBy?: string; readOnly: boolean }) {
  return (
    <span className="relative block">
      {unit === 'peso' && <span aria-hidden className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted">₱</span>}
      <input id={id} value={value} onChange={(e) => onChange(e.target.value)} inputMode="decimal" readOnly={readOnly} aria-label={label} aria-invalid={!!error} aria-describedby={describedBy}
        className={`${input} tabular ${unit === 'peso' ? 'pl-7' : 'pr-8'}`} />
      {unit === 'pct' && <span aria-hidden className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted">%</span>}
    </span>
  );
}

type Row = { id: number; over: string; base: string; rate: string };
const toRows = (config: unknown): Row[] => {
  const b = (config as { brackets?: Record<string, number>[] }).brackets;
  return (Array.isArray(b) && b.length ? b : [{}]).map((x, i) => ({ id: i, over: shown(x.over, 'peso'), base: shown(x.base, 'peso'), rate: shown(x.rate, 'pct') }));
};

/** One deduction rule as plain fields; the API still validates the stored shape. */
export function DeductionEditor({ kind, label, config, today, since, readOnly = false }: { kind: string; label: string; config: unknown; today: string; since?: string; readOnly?: boolean }) {
  const specs = FIELDS[kind as keyof typeof FIELDS];
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries((specs ?? []).map((f) => [f.key, shown((config as Record<string, unknown>)[f.key], f.unit)])));
  const [rows, setRows] = useState<Row[]>(() => toRows(config));
  const nextId = useRef(rows.length); // ids are per form, so server and client render the same ones
  const [from, setFrom] = useState(today);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const build = (): Record<string, string> | { config: unknown } => {
    const errs: Record<string, string> = {};
    const num = (k: string, raw: string, unit: Unit) => { const v = parseField(raw, unit); if (typeof v === 'string') errs[k] = v; return v as number; };
    if (!specs) {
      const brackets = rows.map((r) => Object.fromEntries(BRACKET.map((c) => [c.key, num(`${r.id}.${c.key}`, r[c.key], c.unit)])) as { over: number; base: number; rate: number });
      if (!rows.length) errs.form = 'Add at least one row.';
      brackets.forEach((b, i) => { if (i && !errs[`${rows[i]!.id}.over`] && b.over <= brackets[i - 1]!.over) errs[`${rows[i]!.id}.over`] = 'Must be higher than the row above.'; });
      return Object.keys(errs).length ? errs : { config: { brackets } };
    }
    const c = Object.fromEntries(specs.map((f) => [f.key, num(f.key, vals[f.key] ?? '', f.unit)]));
    if (kind === 'sss' && !errs.mscStep && c.mscStep === 0) errs.mscStep = 'Must be more than ₱0.';
    if (kind === 'sss' && !errs.mscMax && !errs.mscMin && c.mscMax! < c.mscMin!) errs.mscMax = 'Must be at least the lowest salary credit.';
    if (kind === 'philhealth' && !errs.ceiling && !errs.floor && c.ceiling! < c.floor!) errs.ceiling = 'Must be at least the lowest monthly pay counted.';
    return Object.keys(errs).length ? errs : { config: c };
  };

  const err = (k: string) => errors[k];
  const fieldName = (path: string) => { const row = /^brackets\.(\d+)/.exec(path)?.[1]; return specs?.find((f) => f.key === path)?.label ?? (row ? `Row ${Number(row) + 1}` : ''); };
  return (
    <form
      className="flex flex-col gap-4"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        const out = build();
        if (!('config' in out)) return void setErrors(out);
        setBusy(true);
        const res = await setDeduction(kind, from, out.config);
        setBusy(false);
        if (!res.ok) {
          const details = Array.isArray(res.details) ? (res.details as { path: string; message: string }[]) : [];
          return void setErrors({ form: details.length ? details.map((d) => [fieldName(String(d.path)), d.message].filter(Boolean).join(': ')).join(' ') : res.error });
        }
        setErrors({});
        toast.success(`${label} saved. It applies from ${day(from)}.`);
      }}
    >
      {specs ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {specs.map((f) => {
            const id = `${kind}-${f.key}`;
            return (
              <div key={f.key} className="flex flex-col gap-1">
                <label htmlFor={id} className="text-xs font-medium">{f.label}</label>
                <Amount id={id} unit={f.unit} value={vals[f.key] ?? ''} onChange={(v) => setVals({ ...vals, [f.key]: v })} error={err(f.key)} describedBy={`${id}-help${err(f.key) ? ` ${id}-err` : ''}`} readOnly={readOnly} />
                <p id={`${id}-help`} className="text-xs text-muted">{f.help}</p>
                {err(f.key) && <p id={`${id}-err`} className="text-xs text-danger">{err(f.key)}</p>}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <Table label={`${label} brackets`}>
            <TableHeader><TableRow>{BRACKET.map((c) => <TableHead key={c.key} className="text-xs">{c.label}</TableHead>)}{!readOnly && <TableHead><span className="sr-only">Remove</span></TableHead>}</TableRow></TableHeader>
            <TableBody>
              {rows.map((r, i) => (
                <TableRow key={r.id} className="align-top hover:bg-transparent">
                  {BRACKET.map((c) => {
                    const k = `${r.id}.${c.key}`;
                    return (
                      <TableCell key={c.key} className="min-w-32 align-top whitespace-normal">
                        <Amount id={`tax-${k}`} unit={c.unit} value={r[c.key]} onChange={(v) => setRows(rows.map((x) => (x.id === r.id ? { ...x, [c.key]: v } : x)))} label={`Row ${i + 1}: ${c.label}`} error={err(k)} describedBy={err(k) ? `tax-${k}-err` : undefined} readOnly={readOnly} />
                        {err(k) && <p id={`tax-${k}-err`} className="mt-1 text-xs text-danger">{err(k)}</p>}
                      </TableCell>
                    );
                  })}
                  {!readOnly && <TableCell className="align-top"><Button type="button" size="sm" variant="ghost" disabled={rows.length === 1} onClick={() => { setRows(rows.filter((x) => x.id !== r.id)); setErrors({}); }} aria-label={`Remove row ${i + 1}`}>Remove</Button></TableCell>}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {!readOnly && <Button type="button" size="sm" variant="secondary" className="self-start" onClick={() => setRows([...rows, { id: nextId.current++, over: '', base: '', rate: '' }])}>Add row</Button>}
        </div>
      )}
      {err('form') && <p role="alert" className="text-xs text-danger">{err('form')}</p>}
      {Object.keys(errors).some((k) => k !== 'form') && <p role="alert" className="text-xs text-danger">Fix the fields marked in red, then save again.</p>}
      <p className="rounded-xl bg-paper-2 px-3 py-2 text-xs text-ink-2">
        {since ? <>These figures have been in effect since <strong>{since}</strong>.</> : <>No {label} figures yet: payroll cannot run until they are saved.</>}
        {!readOnly && <> Saving applies your changes to pay from <strong>{day(from || today)}</strong>; earlier pay keeps the old figures.</>}
      </p>
      {!readOnly && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-xs font-medium">Applies from
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} required className={input} />
          </label>
          <Button type="submit" loading={busy}>Save {label}</Button>
        </div>
      )}
    </form>
  );
}
