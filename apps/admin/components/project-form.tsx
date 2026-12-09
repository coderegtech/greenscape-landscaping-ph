'use client';
import { Button } from '@greenscape/ui/components/button';
import { toast } from '@greenscape/ui/components/sonner';
import { PROJECT_STATUSES } from '@greenscape/validation';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { saveProject } from '@/app/(console)/projects/actions';

/** Money fields hold pesos as typed ("150,000.50"); the API turns them into centavos. */
export interface ProjectData {
  id: string | null; name: string; clientName: string; siteAddress: string; status: string; startDate: string; endDate: string;
  budget: string; actual: string; notes: string; crew: string[];
}
const input = 'h-10 w-full border border-rule-strong bg-paper-3 px-3 text-sm text-ink aria-invalid:border-danger';

export function ProjectForm({ initial, people }: { initial: ProjectData; people: { id: string; name: string }[] }) {
  const router = useRouter();
  const [f, setF] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof ProjectData, v: string) => setF((x) => ({ ...x, [k]: v }));

  const field = (k: keyof ProjectData, label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="flex flex-col gap-1 text-sm font-medium">{label}
      <input value={f[k] as string} onChange={(e) => set(k, e.target.value)} className={input} aria-invalid={errors[k] ? true : undefined} {...extra} />
      {errors[k] && <span role="alert" className="text-xs text-danger">{errors[k]}</span>}
    </label>
  );
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await saveProject(f.id, { ...f, startDate: f.startDate || null, endDate: f.endDate || null, budget: f.budget || '0', actual: f.actual || '0' });
    setBusy(false);
    if (!res.ok) {
      if (Array.isArray(res.details)) setErrors(Object.fromEntries((res.details as { path: string; message: string }[]).map((d) => [d.path, d.message])));
      return void toast.error(res.status === 400 ? 'Some fields need attention' : res.error);
    }
    setErrors({});
    toast.success('Saved');
    router.refresh();
  };
  const toggle = (id: string) => setF((x) => ({ ...x, crew: x.crew.includes(id) ? x.crew.filter((c) => c !== id) : [...x.crew, id] }));

  return (
    <form onSubmit={save} noValidate className="flex max-w-3xl flex-col gap-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">{field('name', 'Project name', { required: true, maxLength: 120 })}</div>
        {field('clientName', 'Client', { required: true, maxLength: 120 })}
        <label className="flex flex-col gap-1 text-sm font-medium">Status
          <select value={f.status} onChange={(e) => set('status', e.target.value)} className={input}>
            {Object.entries(PROJECT_STATUSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <div className="sm:col-span-2">{field('siteAddress', 'Site address', { required: true, maxLength: 300 })}</div>
        {field('startDate', 'Start date', { type: 'date' })}
        {field('endDate', 'End date', { type: 'date' })}
        {field('budget', 'Budget (₱)', { inputMode: 'decimal', placeholder: '0.00' })}
        {field('actual', 'Actual cost so far (₱)', { inputMode: 'decimal', placeholder: '0.00' })}
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Crew</legend>
        {people.length ? (
          <div className="grid max-h-64 gap-1 overflow-y-auto rounded-xl border border-rule p-2 sm:grid-cols-2">
            {people.map((p) => (
              <label key={p.id} className="flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm hover:bg-paper-2">
                <input type="checkbox" checked={f.crew.includes(p.id)} onChange={() => toggle(p.id)} className="size-4" />
                {p.name}
              </label>
            ))}
          </div>
        ) : <p className="text-sm text-muted">No active employees to assign yet.</p>}
        {errors.crew && <span role="alert" className="text-xs text-danger">{errors.crew}</span>}
      </fieldset>
      <label className="flex flex-col gap-1 text-sm font-medium">Notes
        <textarea value={f.notes} onChange={(e) => set('notes', e.target.value)} rows={4} maxLength={4000} className="border border-rule-strong bg-paper-3 p-3 text-sm" />
      </label>
      <Button type="submit" loading={busy} className="self-start">{f.id ? 'Save changes' : 'Create project'}</Button>
    </form>
  );
}
