'use client';
import { Button } from '@greenscape/ui/components/button';
import { toast } from '@greenscape/ui/components/sonner';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { setDeduction, setRate } from '@/app/(console)/payroll/actions';

const input = 'h-10 w-full border border-rule-strong bg-paper-3 px-3 text-sm text-ink';

/** Daily rate from a date. Typed in pesos; the API stores centavos. */
export function RateEditor({ employeeId, name, rate, today }: { employeeId: string; name: string; rate: string; today: string }) {
  const router = useRouter();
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
        router.refresh();
      }}
    >
      <label className="flex w-32 flex-col gap-1 text-xs font-medium">Daily rate (₱)
        <input value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value })} inputMode="decimal" required placeholder="0.00" className={input} aria-label={`Daily rate for ${name}`} />
      </label>
      <label className="flex w-40 flex-col gap-1 text-xs font-medium">From
        <input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} required className={input} aria-label={`Rate for ${name} from`} />
      </label>
      <Button type="submit" size="sm" variant="secondary" loading={busy}>Save</Button>
    </form>
  );
}

/** One deduction rule as JSON, validated by the API against its schema. */
export function DeductionEditor({ kind, label, config, today }: { kind: string; label: string; config: unknown; today: string }) {
  const router = useRouter();
  const [text, setText] = useState(JSON.stringify(config, null, 2));
  const [from, setFrom] = useState(today);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        let parsed: unknown;
        try { parsed = JSON.parse(text); } catch { return void setErrors(['This is not valid JSON.']); }
        setBusy(true);
        const res = await setDeduction(kind, from, parsed);
        setBusy(false);
        if (!res.ok) {
          setErrors(Array.isArray(res.details) ? (res.details as { path: string; message: string }[]).map((d) => `${d.path}: ${d.message}`) : [res.error]);
          return;
        }
        setErrors([]);
        toast.success(`${label} rule saved from ${from}`);
        router.refresh();
      }}
    >
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={Math.min(14, text.split('\n').length + 1)} spellCheck={false} className="border border-rule-strong bg-paper-3 p-3 font-mono text-xs" aria-label={`${label} rule`} />
      {errors.map((m) => <p key={m} role="alert" className="text-xs text-danger">{m}</p>)}
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-xs font-medium">Applies from
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} required className={input} />
        </label>
        <Button type="submit" size="sm" loading={busy}>Save {label} rule</Button>
      </div>
    </form>
  );
}
