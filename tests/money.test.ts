import { describe, expect, it } from 'vitest';
import { AppError } from '../src/errors.js';
import { formatCents, parseUsdToCents } from '../src/domain/money.js';

describe('parseUsdToCents', () => {
  it.each([
    ['10', 1_000],
    ['10.5', 1_050],
    ['10.50', 1_050],
    ['0.01', 1],
    ['1000.00', 100_000],
    [10.5, 1_050],
    [100, 10_000],
  ])('parses %s into %i cents', (input, expected) => {
    expect(parseUsdToCents(input)).toBe(expected);
  });

  it.each(['', ' ', '10.001', '-10', '+10', '1,000', '1e3', '0x10', 'ten', '.50', '10.'])(
    'rejects invalid amount %j',
    (input) => {
      expect(() => parseUsdToCents(input)).toThrow(AppError);
    },
  );

  it('rejects invalid number inputs', () => {
    expect(() => parseUsdToCents(Number.NaN)).toThrow(AppError);
    expect(() => parseUsdToCents(Number.POSITIVE_INFINITY)).toThrow(AppError);
    expect(() => parseUsdToCents(10.001)).toThrow(AppError);
    expect(() => parseUsdToCents(null)).toThrow(AppError);
    expect(() => parseUsdToCents({})).toThrow(AppError);
  });
});

describe('formatCents', () => {
  it.each([
    [0, '0.00'],
    [5, '0.05'],
    [1_000, '10.00'],
    [12_345, '123.45'],
    [100_000, '1000.00'],
    [-2_505, '-25.05'],
  ])('formats %i as %s', (cents, expected) => {
    expect(formatCents(cents)).toBe(expected);
  });

  it('rejects non-integer cents', () => {
    expect(() => formatCents(10.5)).toThrow();
  });
});
