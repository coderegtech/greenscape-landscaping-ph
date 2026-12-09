'use server';
// Calls the API with the staff member's own token; the API checks payroll.* and audits every write.
import { api, attempt } from '@greenscape/auth/api';
import { z } from '@greenscape/validation';
import { refresh, revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

const Any = z.any();
const Id = z.string().uuid();
const post = (body: unknown = {}) => ({ method: 'POST', body: JSON.stringify(body) });
// refresh() redraws the current page in the action's own response (a second client refresh can race it under load).
const done = (id: string) => { revalidatePath('/payroll'); revalidatePath(`/payroll/${id}`); revalidatePath('/approvals'); refresh(); };

export async function startRun(date: string) {
  const res = await attempt(() => api('/v1/payroll/runs', z.object({ id: z.string() }), post({ date })));
  if (res.ok) { revalidatePath('/payroll'); redirect(`/payroll/${res.data.id}`); }
  return res;
}
/** One step of a run: recompute, submit or lock. */
export async function runStep(id: string, step: 'compute' | 'submit' | 'lock') {
  return attempt(async () => { const out = await api(`/v1/payroll/runs/${Id.parse(id)}/${z.enum(['compute', 'submit', 'lock']).parse(step)}`, Any, post()); done(id); return out; });
}
export async function decidePayroll(id: string, decision: 'APPROVED' | 'REJECTED', note?: string) {
  return attempt(async () => { const out = await api(`/v1/payroll/runs/${Id.parse(id)}/decision`, Any, post({ decision, note })); done(id); return out; });
}
export async function setRate(employeeId: string, dailyRate: string, effectiveFrom: string) {
  return attempt(async () => { const out = await api(`/v1/payroll/rates/${Id.parse(employeeId)}`, Any, { method: 'PUT', body: JSON.stringify({ dailyRate, effectiveFrom }) }); revalidatePath('/payroll/rates'); refresh(); return out; });
}
export async function setDeduction(kind: string, effectiveFrom: string, config: unknown) {
  return attempt(async () => { const out = await api(`/v1/payroll/deductions/${encodeURIComponent(kind)}`, Any, { method: 'PUT', body: JSON.stringify({ effectiveFrom, config }) }); revalidatePath('/payroll/deductions'); refresh(); return out; });
}
