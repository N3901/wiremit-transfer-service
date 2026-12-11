import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { calculateFeeBreakdown } from '../domain/fee.js';
import { AppError } from '../errors.js';
import { recipientBelongsToCustomer } from '../repositories/recipients.js';
import {
  findTransferById,
  findTransferByKey,
  markTransferCancelled,
} from '../repositories/transfers.js';
import type { TransferRow } from '../types.js';

export interface CreateTransferParams {
  customerId: string;
  recipientId: string;
  amountCents: number;
  idempotencyKey?: string;
}

export interface CreateTransferResult {
  transfer: TransferRow;
  created: boolean;
}

function newReference(): string {
  // Human-readable, effectively collision-free reference shown to customers.
  return `WMT-${randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase()}`;
}

/**
 * Create a transfer atomically:
 *   1. lock the customer row (serialises transfers for that customer),
 *   2. replay an existing transfer for the same idempotency key if present,
 *   3. verify the recipient belongs to the customer,
 *   4. insert the transfer as PENDING.
 *
 * The row lock means two concurrent retries with the same idempotency key see
 * each other, so the unique key is never violated by a race.
 */
export async function createTransfer(
  pool: Pool,
  params: CreateTransferParams,
): Promise<CreateTransferResult> {
  const breakdown = calculateFeeBreakdown(params.amountCents);
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const customer = await client.query('SELECT id FROM customers WHERE id = $1 FOR UPDATE', [
      params.customerId,
    ]);

    if ((customer.rowCount ?? 0) === 0) {
      throw new AppError(400, 'CUSTOMER_NOT_FOUND', 'Customer not found for this transfer.');
    }

    if (params.idempotencyKey) {
      const existing = await findTransferByKey(client, params.customerId, params.idempotencyKey);

      if (existing) {
        const sameRequest =
          existing.recipient_id === params.recipientId &&
          existing.amount_cents === params.amountCents;

        if (!sameRequest) {
          throw new AppError(
            409,
            'IDEMPOTENCY_KEY_REUSED',
            'This idempotency key was already used for a different transfer.',
            { transferId: existing.id },
          );
        }

        await client.query('COMMIT');
        return { transfer: existing, created: false };
      }
    }

    const recipientBelongs = await recipientBelongsToCustomer(
      client,
      params.recipientId,
      params.customerId,
    );

    if (!recipientBelongs) {
      throw new AppError(
        400,
        'RECIPIENT_NOT_FOUND',
        'Recipient not found for this customer.',
      );
    }

    const inserted = await client.query<{ id: string }>(
      `INSERT INTO transfers
         (reference, customer_id, recipient_id, amount_cents, fee_cents, total_cents,
          status, idempotency_key)
       VALUES ($1, $2, $3, $4, $5, $6, 'PENDING', $7)
       RETURNING id`,
      [
        newReference(),
        params.customerId,
        params.recipientId,
        breakdown.amountCents,
        breakdown.feeCents,
        breakdown.totalCents,
        params.idempotencyKey ?? null,
      ],
    );

    const transferId = inserted.rows[0]?.id;
    if (!transferId) {
      throw new Error('Transfer insert returned no id.');
    }

    const transfer = await findTransferById(client, transferId);
    if (!transfer) {
      throw new Error('Transfer could not be loaded after insert.');
    }

    await client.query('COMMIT');

    return { transfer, created: true };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Cancel a transfer. Only PENDING transfers can be cancelled:
 *   - unknown id  -> 404 TRANSFER_NOT_FOUND
 *   - other status -> 409 TRANSFER_NOT_PENDING
 */
export async function cancelTransfer(pool: Pool, id: string): Promise<TransferRow> {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const cancelled = await markTransferCancelled(client, id);

    if (!cancelled) {
      const existing = await findTransferById(client, id);

      if (!existing) {
        throw new AppError(404, 'TRANSFER_NOT_FOUND', 'Transfer not found.');
      }

      throw new AppError(
        409,
        'TRANSFER_NOT_PENDING',
        `Only PENDING transfers can be cancelled; this transfer is ${existing.status}.`,
        { status: existing.status },
      );
    }

    await client.query('COMMIT');
    return cancelled;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
