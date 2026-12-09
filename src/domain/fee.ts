import { AppError } from '../errors.js';

/** 3% expressed in basis points (1 bp = 0.01%). */
export const FEE_RATE_BPS = 300;

/** Minimum fee from the brief: USD 2.00. */
export const MIN_FEE_CENTS = 200;

export interface FeeBreakdown {
  amountCents: number;
  feeCents: number;
  totalCents: number;
}

/**
 * Calculate Wiremit's fee in integer cents.
 *
 * Rule: 3% of the amount, with a minimum of USD 2.00. The fee is rounded
 * half-up to the nearest cent.
 *
 * This is the corrected implementation. A common bug is doing this with
 * floating point (`Math.max(amount * 0.03, 2)`) and then multiplying by 100,
 * which produces values such as 299.99999999999994 and can lose or gain a
 * cent. Using integer cents and an integer half-up division avoids that
 * entirely.
 */
export function calculateFeeCents(amountCents: number): number {
  if (!Number.isSafeInteger(amountCents) || amountCents < 0) {
    throw new AppError(
      400,
      'INVALID_AMOUNT',
      'Fee can only be calculated for a non-negative integer number of cents.',
    );
  }

  // amountCents * 300 / 10_000 == 3%. Add 5_000 before the floor division to
  // round half-up to the nearest cent.
  const rounded = Math.floor((amountCents * FEE_RATE_BPS + 5_000) / 10_000);

  return Math.max(rounded, MIN_FEE_CENTS);
}

export function calculateFeeBreakdown(amountCents: number): FeeBreakdown {
  const feeCents = calculateFeeCents(amountCents);

  return {
    amountCents,
    feeCents,
    totalCents: amountCents + feeCents,
  };
}
