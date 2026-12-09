import { describe, expect, it } from 'vitest';
import { parseField, shown } from '../../apps/admin/lib/payroll';

describe('payroll deduction fields', () => {
  it('turns pesos and percents into stored centavos and fractions', () => {
    expect(parseField('₱35,000.00', 'peso')).toBe(3_500_000);
    expect(parseField('0.1', 'peso')).toBe(10);
    expect(parseField('4.5', 'pct')).toBe(0.045);
    expect(parseField('15%', 'pct')).toBe(0.15);
  });
  it('shows stored values back without float noise', () => {
    expect(shown(3_500_000, 'peso')).toBe('35000.00');
    expect(shown(0.15, 'pct')).toBe('15');
    expect(shown(0.045, 'pct')).toBe('4.5');
    expect(parseField(shown(0.07, 'pct'), 'pct')).toBe(0.07);
  });
  it('rejects blanks, negatives, nonsense and out-of-range values with a message', () => {
    for (const [raw, unit] of [['', 'peso'], ['-5', 'peso'], ['abc', 'pct'], ['101', 'pct'], ['1.234', 'peso'], ['20000000', 'peso']] as const) {
      expect(typeof parseField(raw, unit)).toBe('string');
    }
  });
});
