import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { calculateFeeBreakdown } from '../domain/fee.js';
import { formatCents } from '../domain/money.js';
import { AppError } from '../errors.js';
import { recipientBelongsToCustomer } from '../repositories/recipients.js';
import { findTransferById, findTransferByKey } from '../repositories/transfers.js';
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
  remainingBalanceCents: number;
}

function newReference(): string {
  // Human-readable, effectively collision-free reference shown to customers.
  return `WMT-${randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase()}`;
}

/**
 * Create a transfer atomically:
 *   1. lock the customer's wallet row,
 *   2. replay an existing transfer for the same idempotency key if present,
 *   3. verify the recipient belongs to the customer,
 *   4. check funds,
 *   5. insert the transfer and debit amount + fee.
 *
 * The row lock means two concurrent requests cannot both spend the same
 * balance.
 */
export async function createTransfer(
  pool: Pool,
  params: CreateTransferParams,
): Promise<CreateTransferResult> {
  const breakdown = calculateFeeBreakdown(params.amountCents);
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const walletResult = await client.query<{ balance_cents: number }>(
      'SELECT balance_cents FROM wallets WHERE customer_id = $1 FOR UPDATE',
      [params.customerId],
    );
    const wallet = walletResult.rows[0];

    if (!wallet) {
      throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found.');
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
        return {
          transfer: existing,
          created: false,
          remainingBalanceCents: wallet.balance_cents,
        };
      }
    }

    const recipientBelongs = await recipientBelongsToCustomer(
      client,
      params.recipientId,
      params.customerId,
    );

    if (!recipientBelongs) {
      throw new AppError(
        404,
        'RECIPIENT_NOT_FOUND',
        'Recipient not found for this customer.',
      );
    }

    if (wallet.balance_cents < breakdown.totalCents) {
      throw new AppError(
        422,
        'INSUFFICIENT_FUNDS',
        'The wallet does not have enough funds for this transfer.',
        {
          required: formatCents(breakdown.totalCents),
          available: formatCents(wallet.balance_cents),
        },
      );
    }

    const inserted = await client.query<{ id: string }>(
      `INSERT INTO transfers
         (reference, customer_id, recipient_id, amount_cents, fee_cents, total_cents, idempotency_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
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

    const updatedWallet = await client.query<{ balance_cents: number }>(
      `UPDATE wallets
       SET balance_cents = balance_cents - $2,
           updated_at = now()
       WHERE customer_id = $1
       RETURNING balance_cents`,
      [params.customerId, breakdown.totalCents],
    );

    const remainingBalanceCents =
      updatedWallet.rows[0]?.balance_cents ?? wallet.balance_cents - breakdown.totalCents;

    const transfer = await findTransferById(client, transferId);
    if (!transfer) {
      throw new Error('Transfer could not be loaded after insert.');
    }

    await client.query('COMMIT');

    return { transfer, created: true, remainingBalanceCents };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
