'use client';
import { Button } from '@greenscape/ui/components/button';
import { toast } from '@greenscape/ui/components/sonner';
import { FINANCE_CATEGORIES, FINANCE_KINDS } from '@greenscape/validation';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { deleteEntry, reserveReceipt, saveEntry } from '@/app/(console)/finance/actions';

export interface EntryData { id: string | null; kind: 'INCOME' | 'EXPENSE'; date: string; category: string; description: string; amount: string; hasReceipt: boolean }
const input = 'h-10 w-full border border-rule-strong bg-paper-3 px-3 text-sm text-ink aria-invalid:border-danger';
const TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const MAX = 10 * 1024 * 1024;

export function FinanceEntryForm({ initial }: { initial: EntryData }) {
  const router = useRouter();
  const [f, setF] = useState(initial);
  const [file, setFile] = useState<File | null>(null);
  const [dropReceipt, setDropReceipt] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<'save' | 'delete' | null>(null);
  const set = <K extends keyof EntryData>(k: K, v: EntryData[K]) => setF((x) => ({ ...x, [k]: v }));

  /** Uploads the chosen file first; undefined keeps the current receipt, null removes it. */
  const receiptId = async (): Promise<string | null | undefined> => {
    if (!file) return dropReceipt ? null : undefined;
    const slot = await reserveReceipt(file.type, file.size);
    if (!slot.ok) throw new Error(slot.error);
    const put = await fetch(slot.data.uploadUrl, { method: 'PUT', headers: { 'content-type': file.type, 'x-upsert': 'false' }, body: file });
    if (!put.ok) throw new Error('The receipt did not upload. Please try again.');
    return slot.data.id;
  };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('save');
    let receipt: string | null | undefined;
    try { receipt = await receiptId(); } catch (err) { setBusy(null); return void toast.error((err as Error).message); }
    // A new entry navigates to its own page from the server, so this only returns on failure or an edit.
    const res = await saveEntry(f.id, { kind: f.kind, date: f.date, category: f.category, description: f.description, amount: f.amount, receiptId: receipt });
    setBusy(null);
    if (!res.ok) {
      if (Array.isArray(res.details)) setErrors(Object.fromEntries((res.details as { path: string; message: string }[]).map((d) => [d.path, d.message])));
      return void toast.error(res.status === 400 && Array.isArray(res.details) ? 'Some fields need attention' : res.error);
    }
    setErrors({}); setFile(null); setDropReceipt(false);
    toast.success('Saved');
    router.refresh();
  };
  const remove = async () => {
    if (!f.id || !window.confirm('Delete this entry? This cannot be undone.')) return;
    setBusy('delete');
    const res = await deleteEntry(f.id);
    setBusy(null);
    if (res && !res.ok) toast.error(res.error);
  };
  const err = (k: string) => errors[k] && <span role="alert" className="text-xs text-danger">{errors[k]}</span>;

  return (
    <form onSubmit={save} noValidate className="flex max-w-2xl flex-col gap-5">
      <fieldset className="flex gap-2">
        <legend className="mb-1 text-sm font-medium">Type</legend>
        {(['EXPENSE', 'INCOME'] as const).map((k) => (
          <label key={k} className="flex h-10 items-center gap-2 border border-rule-strong px-3 text-sm has-checked:border-signal has-checked:bg-paper-2">
            <input type="radio" name="kind" checked={f.kind === k} onChange={() => setF((x) => ({ ...x, kind: k, category: FINANCE_CATEGORIES[k][0] }))} />{FINANCE_KINDS[k]}
          </label>
        ))}
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm font-medium">Date
          <input type="date" required value={f.date} onChange={(e) => set('date', e.target.value)} className={input} aria-invalid={errors.date ? true : undefined} />{err('date')}
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">Amount (₱)
          <input required inputMode="decimal" placeholder="0.00" value={f.amount} onChange={(e) => set('amount', e.target.value)} className={input} aria-invalid={errors.amount ? true : undefined} />{err('amount')}
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">Category
          <select value={f.category} onChange={(e) => set('category', e.target.value)} className={input}>
            {FINANCE_CATEGORIES[f.kind].map((c) => <option key={c}>{c}</option>)}
          </select>{err('category')}
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">Description
          <input required maxLength={200} value={f.description} onChange={(e) => set('description', e.target.value)} className={input} aria-invalid={errors.description ? true : undefined} placeholder="What it was for" />{err('description')}
        </label>
      </div>
      <div className="flex flex-col gap-2">
        <label className="flex flex-col gap-1 text-sm font-medium">{f.hasReceipt ? 'Replace receipt' : 'Receipt'} <span className="font-normal text-muted">Photo or PDF, up to 10 MB</span>
          <input
            type="file" accept={TYPES.join(',')} className="text-sm"
            onChange={(e) => {
              const x = e.target.files?.[0] ?? null;
              if (x && (!TYPES.includes(x.type) || x.size > MAX)) { e.target.value = ''; return void toast.error('Use a JPG, PNG, WebP or PDF of 10 MB or less'); }
              setFile(x);
            }}
          />
        </label>
        {f.hasReceipt && !file && (
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={dropReceipt} onChange={(e) => setDropReceipt(e.target.checked)} />Remove the current receipt</label>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={busy === 'save'} disabled={!!busy}>{f.id ? 'Save changes' : 'Add entry'}</Button>
        {f.id && <Button type="button" variant="danger" loading={busy === 'delete'} disabled={!!busy} onClick={remove}>Delete</Button>}
      </div>
    </form>
  );
}
