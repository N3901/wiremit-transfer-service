import { describe, expect, it } from 'vitest';
import { AppError } from '../src/errors.js';
import { calculateFeeBreakdown, calculateFeeCents } from '../src/domain/fee.js';

describe('calculateFeeCents', () => {
  const cases: Array<{ amountCents: number; feeCents: number; label: string }> = [
    { amountCents: 1_000, feeCents: 200, label: 'USD 10.00 (minimum fee)' },
    { amountCents: 5_000, feeCents: 200, label: 'USD 50.00 (3% is below minimum)' },
    { amountCents: 6_667, feeCents: 200, label: 'USD 66.67 (3% rounds to minimum)' },
    { amountCents: 6_699, feeCents: 201, label: 'USD 66.99 (just above minimum)' },
    { amountCents: 8_349, feeCents: 250, label: 'USD 83.49 (rounds down)' },
    { amountCents: 8_350, feeCents: 251, label: 'USD 83.50 (rounds half-up)' },
    { amountCents: 10_000, feeCents: 300, label: 'USD 100.00' },
    { amountCents: 10_049, feeCents: 301, label: 'USD 100.49 (rounds down)' },
    { amountCents: 10_050, feeCents: 302, label: 'USD 100.50 (rounds half-up)' },
    { amountCents: 100_000, feeCents: 3_000, label: 'USD 1,000.00 (maximum amount)' },
  ];

  it.each(cases)('charges the correct fee for $label', ({ amountCents, feeCents }) => {
    expect(calculateFeeCents(amountCents)).toBe(feeCents);
  });

  it('never returns less than the USD 2.00 minimum', () => {
    for (let amount = 1_000; amount <= 7_000; amount += 1) {
      expect(calculateFeeCents(amount)).toBeGreaterThanOrEqual(200);
    }
  });

  it('does not lose a cent to floating point (the fee bug)', () => {
    // A naive `Math.max(amount * 0.03, 2) * 100` implementation produces
    // values such as 299.99999999999994 for 100.00 and 250.99999999999997 for
    // 83.50. Integer maths keeps every result exact.
    expect(calculateFeeCents(10_000)).toBe(300);
    expect(calculateFeeCents(8_350)).toBe(251);
    expect(Number.isInteger(calculateFeeCents(8_350))).toBe(true);
  });

  it('rejects invalid cent values', () => {
    expect(() => calculateFeeCents(-1)).toThrow(AppError);
    expect(() => calculateFeeCents(10.5)).toThrow(AppError);
    expect(() => calculateFeeCents(Number.NaN)).toThrow(AppError);
  });
});

describe('calculateFeeBreakdown', () => {
  it('returns amount, fee and total in cents', () => {
    expect(calculateFeeBreakdown(10_000)).toEqual({
      amountCents: 10_000,
      feeCents: 300,
      totalCents: 10_300,
    });
  });

  it('uses the minimum fee in the total', () => {
    expect(calculateFeeBreakdown(1_000)).toEqual({
      amountCents: 1_000,
      feeCents: 200,
      totalCents: 1_200,
    });
  });
});
