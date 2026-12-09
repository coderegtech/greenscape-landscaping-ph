'use client';
import { Button } from '@greenscape/ui/components/button';
import { toast } from '@greenscape/ui/components/sonner';
import { RATING_LABELS } from '@greenscape/validation';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { saveReview } from '@/app/(console)/performance/actions';

export function ReviewForm({ employeeId, quarter, initial }: { employeeId: string; quarter: string; initial: { rating: number; notes: string } | null }) {
  const router = useRouter();
  const [rating, setRating] = useState(initial?.rating ?? 0);
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  return (
    <form
      noValidate
      className="flex max-w-2xl flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!rating) return void setErrors({ rating: 'Pick a rating from 1 to 5' });
        setBusy(true);
        const res = await saveReview(employeeId, quarter, rating, notes);
        setBusy(false);
        if (!res.ok) {
          if (Array.isArray(res.details)) setErrors(Object.fromEntries((res.details as { path: string; message: string }[]).map((d) => [d.path, d.message])));
          return void toast.error(res.status === 400 && Array.isArray(res.details) ? 'Some fields need attention' : res.error);
        }
        setErrors({});
        toast.success('Review saved');
        router.refresh();
      }}
    >
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Rating</legend>
        <div className="flex flex-wrap gap-2">
          {([1, 2, 3, 4, 5] as const).map((n) => (
            <label key={n} className="flex min-h-10 cursor-pointer items-center gap-2 border border-rule-strong px-3 text-sm has-checked:border-signal has-checked:bg-paper-2">
              <input type="radio" name="rating" value={n} checked={rating === n} onChange={() => setRating(n)} />
              {`${n} · ${RATING_LABELS[n]}`}
            </label>
          ))}
        </div>
        {errors.rating && <span role="alert" className="text-xs text-danger">{errors.rating}</span>}
      </fieldset>
      <label className="flex flex-col gap-1 text-sm font-medium">Notes
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={5} maxLength={4000} aria-invalid={errors.notes ? true : undefined} placeholder="Strengths, what to improve, agreed goals for next quarter" className="border border-rule-strong bg-paper-3 p-3 text-sm aria-invalid:border-danger" />
        {errors.notes && <span role="alert" className="text-xs text-danger">{errors.notes}</span>}
      </label>
      <Button type="submit" loading={busy} className="self-start">{initial ? 'Update review' : 'Save review'}</Button>
    </form>
  );
}
