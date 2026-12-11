/** The home loan instalment on the flats page. */
import { describe, expect, it } from 'vitest';
import { monthlyInstalment } from '../src/components/LoanCalculator';

describe('monthly instalment', () => {
  it('matches the usual EMI formula', () => {
    expect(monthlyInstalment(1000000, 12, 20)).toBeCloseTo(11010.86, 1);
    expect(monthlyInstalment(5000000, 10, 15)).toBeCloseTo(53730.26, 1);
  });

  it('works with no interest, and gives nothing for no loan or no time', () => {
    expect(monthlyInstalment(1200000, 0, 10)).toBe(10000);
    expect(monthlyInstalment(0, 12, 20)).toBe(0);
    expect(monthlyInstalment(1000000, 12, 0)).toBe(0);
  });
});
