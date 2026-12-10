'use server';
// The staff member's own clock in/out, with their own token. The API checks attendance.self and takes the time itself.
import { api, attempt } from '@greenscape/auth/api';
import type { ClockState } from '@greenscape/ui/components/clock-card';
import { EmployeeUploadRequest, z } from '@greenscape/validation';
import { revalidatePath } from 'next/cache';

const post = (body: unknown) => ({ method: 'POST', body: JSON.stringify(body) });

export async function clockForm(_prev: ClockState, form: FormData): Promise<ClockState> {
  const type = z.enum(['IN', 'OUT']).parse(form.get('type'));
  const photoId = z.string().uuid().optional().parse(form.get('photoId') || undefined);
  const res = await attempt(() => api('/v1/me/attendance/punch', z.any(), post({ type, photoId })).then(() => revalidatePath('/', 'layout')));
  return res.ok ? { ok: true, type, at: new Date().toISOString() } : { ok: false, error: res.error };
}
export async function selfieSlot(input: unknown) {
  return attempt(() => api('/v1/me/attendance/attachments', z.object({ id: z.string().uuid(), uploadUrl: z.string().url() }), post(EmployeeUploadRequest.parse(input))));
}
