'use client';
import { Button } from '@greenscape/ui/components/button';
import { toast } from '@greenscape/ui/components/sonner';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { runStep, startRun } from '@/app/(console)/payroll/actions';

/** Start the run for the half-month containing a date. */
export function StartRun({ today }: { today: string }) {
  const [date, setDate] = useState(today);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const res = await startRun(date); // navigates to the new run on success
        setBusy(false);
        if (res && !res.ok) toast.error(res.error);
      }}
    >
      <label className="flex flex-col gap-1 text-sm font-medium">Any day in the pay period
        <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} className="h-10 border border-rule-strong bg-paper-3 px-3 text-sm" />
      </label>
      <Button type="submit" loading={busy}>Start payroll</Button>
    </form>
  );
}

const LABEL = { compute: 'Recompute', submit: 'Submit for approval', lock: 'Lock payroll' } as const;
const DONE = { compute: 'Recomputed', submit: 'Sent for approval', lock: 'Locked' } as const;
const CONFIRM = { compute: null, submit: 'Send this payroll for approval? It cannot be changed while it waits.', lock: 'Lock this payroll? Locked payroll is final and cannot be changed.' } as const;

export function RunSteps({ id, steps }: { id: string; steps: (keyof typeof LABEL)[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const go = async (step: keyof typeof LABEL) => {
    if (CONFIRM[step] && !window.confirm(CONFIRM[step])) return;
    setBusy(step);
    const res = await runStep(id, step);
    setBusy(null);
    if (!res.ok) return void toast.error(res.error);
    toast.success(DONE[step]);
    router.refresh();
  };
  return (
    <div className="flex flex-wrap gap-2">
      {steps.map((s) => <Button key={s} size="sm" variant={s === 'compute' ? 'secondary' : 'primary'} loading={busy === s} disabled={!!busy} onClick={() => go(s)}>{LABEL[s]}</Button>)}
    </div>
  );
}
