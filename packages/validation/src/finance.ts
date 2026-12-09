// Finance: manual income and expense entries. Sales and payroll are counted from their own records, never re-entered.
import { z } from 'zod';
import { Ymd } from './hr.ts';
import { Pesos } from './projects.ts';

export const FINANCE_CATEGORIES = {
  INCOME: ['Project payment', 'Service', 'Refund received', 'Other income'],
  EXPENSE: ['Materials', 'Plants and supplies', 'Fuel and transport', 'Equipment', 'Rent', 'Utilities', 'Contractors', 'Marketing', 'Taxes and fees', 'Other expense'],
} as const;
export const FINANCE_KINDS = { INCOME: 'Income', EXPENSE: 'Expense' } as const;

export const FinanceEntryInput = z
  .object({
    kind: z.enum(['INCOME', 'EXPENSE']),
    date: Ymd,
    category: z.string().trim().min(1),
    description: z.string().trim().min(2).max(200),
    amount: Pesos.refine((c) => c > 0, 'Enter an amount above zero'),
    receiptId: z.string().uuid().nullish(),
  })
  .refine((e) => (FINANCE_CATEGORIES[e.kind] as readonly string[]).includes(e.category), { path: ['category'], message: 'Pick a category from the list' });
export type FinanceEntryInput = z.infer<typeof FinanceEntryInput>;

export const FinanceEntryQuery = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  kind: z.enum(['INCOME', 'EXPENSE']).optional(),
});
export const FinanceYear = z.object({ year: z.coerce.number().int().min(2020).max(2100) });
