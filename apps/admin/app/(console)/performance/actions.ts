'use server';
// Calls the API with the staff member's own token; the API checks performance.review, refuses self-review and audits.
import { api, attempt } from '@greenscape/auth/api';
import { Quarter, z } from '@greenscape/validation';
import { refresh, revalidatePath } from 'next/cache';

export async function saveReview(employeeId: string, quarter: string, rating: number, notes: string) {
  return attempt(async () => {
    const out = await api(`/v1/performance/employees/${z.string().uuid().parse(employeeId)}/reviews/${Quarter.parse(quarter)}`, z.any(), { method: 'PUT', body: JSON.stringify({ rating, notes }) });
    revalidatePath('/performance');
    refresh(); // redraws this page in the same response; no second client refresh to race with
    return out;
  });
}
