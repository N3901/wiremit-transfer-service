import { AppError } from '../errors.js';

/** Wiremit transfers are USD only. */
export const CURRENCY = 'USD';

/** Business limits from the practical brief: USD 10.00 to USD 1,000.00. */
export const MIN_TRANSFER_CENTS = 1_000;
export const MAX_TRANSFER_CENTS = 100_000;

const USD_PATTERN = /^(\d+)(?:\.(\d{1,2}))?$/;

/**
 * Parse a USD amount into integer cents.
 *
 * Money is never held as a float in this service: `10.10` becomes `1010`.
 * Accepts strings ("10", "10.5", "10.50") and JSON numbers (10.5). Rejects
 * signs, exponents, thousands separators, and anything with more than 2dp.
 */
export function parseUsdToCents(input: unknown): number {
  if (typeof input !== 'string' && typeof input !== 'number') {
    throw new AppError(
      400,
      'INVALID_AMOUNT',
      'Amount must be a USD string or number, for example "100.00".',
    );
  }

  if (typeof input === 'number' && !Number.isFinite(input)) {
    throw new AppError(400, 'INVALID_AMOUNT', 'Amount must be a finite number.');
  }

  const raw = typeof input === 'number' ? String(input) : input.trim();
  const match = USD_PATTERN.exec(raw);
  const whole = match?.[1];

  if (!match || whole === undefined) {
    throw new AppError(
      400,
      'INVALID_AMOUNT',
      'Amount must be a positive USD amount with at most 2 decimal places, for example "100.00".',
    );
  }

  const fraction = match[2] ?? '';
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));

  if (!Number.isSafeInteger(cents)) {
    throw new AppError(400, 'INVALID_AMOUNT', 'Amount is too large.');
  }

  return cents;
}

/** Format integer cents as a fixed 2dp USD string: 1010 -> "10.10". */
export function formatCents(cents: number): string {
  if (!Number.isSafeInteger(cents)) {
    throw new Error(`Expected integer cents, received ${String(cents)}`);
  }

  const sign = cents < 0 ? '-' : '';
  const absolute = Math.abs(cents);

  return `${sign}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, '0')}`;
}
