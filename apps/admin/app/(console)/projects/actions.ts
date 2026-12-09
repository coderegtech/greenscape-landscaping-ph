'use server';
// Calls the API with the staff member's own token; the API checks projects.manage and audits every write.
import { api, attempt } from '@greenscape/auth/api';
import { z } from '@greenscape/validation';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

const Saved = z.object({ id: z.string() }).passthrough();
const Id = z.string().uuid();

/** New projects continue on their own page (navigated from the server, like new employees). */
export async function saveProject(id: string | null, input: unknown) {
  const res = await attempt(async () => {
    const out = await api(id ? `/v1/projects/${Id.parse(id)}` : '/v1/projects', Saved, { method: id ? 'PUT' : 'POST', body: JSON.stringify(input) });
    revalidatePath('/projects');
    return out;
  });
  if (res.ok && !id) redirect(`/projects/${res.data.id}`);
  return res;
}

export async function projectFromQuotation(quotationId: string) {
  const res = await attempt(() => api('/v1/projects/from-quotation', Saved, { method: 'POST', body: JSON.stringify({ quotationId: Id.parse(quotationId) }) }));
  if (res.ok) {
    revalidatePath('/projects');
    redirect(`/projects/${res.data.id}`);
  }
  return res;
}
