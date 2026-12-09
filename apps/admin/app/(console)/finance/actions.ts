'use server';
// Calls the API with the staff member's own token; the API checks finance.manage and audits every write.
import { api, attempt } from '@greenscape/auth/api';
import { z } from '@greenscape/validation';
import { refresh, revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

const Id = z.string().uuid();
const done = () => { revalidatePath('/finance'); revalidatePath('/finance/entries'); };

/** A one-time upload link for a receipt; the browser sends the file straight to storage. */
export async function reserveReceipt(contentType: string, size: number) {
  return attempt(() => api('/v1/finance/receipts', z.object({ id: z.string(), uploadUrl: z.string() }), { method: 'POST', body: JSON.stringify({ contentType, size }) }));
}
export async function saveEntry(id: string | null, input: unknown) {
  const res = await attempt(async () => {
    const out = await api(id ? `/v1/finance/entries/${Id.parse(id)}` : '/v1/finance/entries', z.object({ id: z.string() }).passthrough(), { method: id ? 'PUT' : 'POST', body: JSON.stringify(input) });
    done(); if (id) { revalidatePath(`/finance/entries/${id}`); refresh(); }
    return out;
  });
  if (res.ok && !id) redirect(`/finance/entries/${res.data.id}`);
  return res;
}
export async function deleteEntry(id: string) {
  const res = await attempt(async () => { await api(`/v1/finance/entries/${Id.parse(id)}`, z.any(), { method: 'DELETE' }); done(); return true; });
  if (res.ok) redirect('/finance/entries');
  return res;
}
