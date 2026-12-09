import { z } from '@greenscape/validation';

export const Entry = z.object({ id: z.string(), kind: z.enum(['INCOME', 'EXPENSE']), date: z.string(), category: z.string(), description: z.string(), amountCentavos: z.number(), hasReceipt: z.boolean(), createdAt: z.string(), updatedAt: z.string() });
export type Entry = z.infer<typeof Entry>;
export const Month = z.object({ month: z.string(), sales: z.number(), otherIncome: z.number(), income: z.number(), payroll: z.number(), otherExpenses: z.number(), expenses: z.number(), net: z.number(), balance: z.number(), byCategory: z.record(z.string(), z.number()) });
export type Month = z.infer<typeof Month>;
export const monthName = (ym: string, style: 'short' | 'long' = 'short') => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-PH', { month: style, ...(style === 'long' ? { year: 'numeric' } : {}), timeZone: 'UTC' });
/** YYYY-MM in Manila time. */
export const thisMonth = () => new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 7);
