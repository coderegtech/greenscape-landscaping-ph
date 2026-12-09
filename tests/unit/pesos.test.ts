import { Pesos, ProjectInput } from '@greenscape/validation';
import { describe, expect, it } from 'vitest';

describe('Pesos → centavos', () => {
  it('converts exactly, without float rounding', () => {
    expect(Pesos.parse('1,250.50')).toBe(125050);
    expect(Pesos.parse('₱0.10')).toBe(10);
    expect(Pesos.parse(19.99)).toBe(1999);
    expect(Pesos.parse('1000')).toBe(100000);
  });
  it('refuses negatives, three decimals and text', () => {
    for (const bad of ['-5', '1.005', 'abc', '']) expect(Pesos.safeParse(bad).success).toBe(false);
  });
  it('a project cannot end before it starts', () => {
    const base = { name: 'Garden', clientName: 'Juan', siteAddress: 'Puerto Princesa' };
    expect(ProjectInput.safeParse({ ...base, startDate: '2026-12-10', endDate: '2026-12-01' }).success).toBe(false);
    expect(ProjectInput.parse({ ...base, startDate: '2026-12-01', endDate: '2026-12-10', budget: '50000' }).budget).toBe(5_000_000);
  });
});
