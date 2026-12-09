import { describe, expect, it } from 'vitest';
import { monthly } from '../../apps/api/src/modules/finance/compute.ts';

describe('monthly P&L', () => {
  it('adds sales, payroll and manual entries per month with a running balance', () => {
    const m = monthly(2026, [{ month: '2026-01', centavos: 100_000 }, { month: '2026-01', centavos: 50_000 }, { month: '2025-12', centavos: 9 }],
      [{ month: '2026-02', centavos: 80_000 }],
      [{ month: '2026-01', centavos: 20_000, kind: 'EXPENSE', category: 'Fuel and transport' }, { month: '2026-02', centavos: 10_000, kind: 'INCOME', category: 'Service' }, { month: '2026-02', centavos: 5_000, kind: 'EXPENSE', category: 'Fuel and transport' }]);
    expect(m).toHaveLength(12);
    expect(m[0]).toMatchObject({ month: '2026-01', sales: 150_000, income: 150_000, otherExpenses: 20_000, expenses: 20_000, net: 130_000, balance: 130_000, byCategory: { 'Fuel and transport': 20_000 } });
    expect(m[1]).toMatchObject({ sales: 0, otherIncome: 10_000, payroll: 80_000, otherExpenses: 5_000, net: -75_000, balance: 55_000 });
    expect(m[11]).toMatchObject({ net: 0, balance: 55_000 });
  });
});
