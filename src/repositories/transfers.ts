import type { Pool } from 'pg';
import type { TransferRow, TransferStatus } from '../types.js';
import type { Db } from './customers.js';

const TRANSFER_SELECT = `
  SELECT t.id,
         t.reference,
         t.customer_id,
         t.recipient_id,
         t.amount_cents,
         t.fee_cents,
         t.total_cents,
         t.currency,
         t.status,
         t.idempotency_key,
         t.created_at,
         r.name AS recipient_name,
         r.bank_name AS recipient_bank_name,
         r.account_number AS recipient_account_number
  FROM transfers t
  JOIN recipients r ON r.id = t.recipient_id
`;

export async function findTransferById(db: Db, id: string): Promise<TransferRow | null> {
  const result = await db.query<TransferRow>(`${TRANSFER_SELECT} WHERE t.id = $1`, [id]);
  return result.rows[0] ?? null;
}

export async function findTransferByKey(
  db: Db,
  customerId: string,
  idempotencyKey: string,
): Promise<TransferRow | null> {
  const result = await db.query<TransferRow>(
    `${TRANSFER_SELECT} WHERE t.customer_id = $1 AND t.idempotency_key = $2`,
    [customerId, idempotencyKey],
  );

  return result.rows[0] ?? null;
}

export interface ListTransfersInput {
  customerId: string;
  status?: TransferStatus;
  /** Omit both limit and offset to return every transfer for the customer. */
  limit?: number;
  offset?: number;
}

/**
 * List a customer's transfers newest first, optionally filtered by status.
 * Each row includes the recipient's name and masked account number.
 */
export async function listTransfers(
  pool: Pool,
  input: ListTransfersInput,
): Promise<{ transfers: TransferRow[]; total: number }> {
  const filterValues: unknown[] = [input.customerId];
  let where = 'WHERE t.customer_id = $1';

  if (input.status) {
    filterValues.push(input.status);
    where += ` AND t.status = $${filterValues.length}`;
  }

  const values = [...filterValues];
  let sql = `${TRANSFER_SELECT} ${where} ORDER BY t.created_at DESC, t.id DESC`;

  if (input.limit !== undefined) {
    values.push(input.limit);
    sql += ` LIMIT $${values.length}`;
  }

  if (input.offset !== undefined) {
    values.push(input.offset);
    sql += ` OFFSET $${values.length}`;
  }

  const [transfers, count] = await Promise.all([
    pool.query<TransferRow>(sql, values),
    pool.query<{ total: number }>(
      `SELECT count(*)::int AS total FROM transfers t ${where}`,
      filterValues,
    ),
  ]);

  return {
    transfers: transfers.rows,
    total: count.rows[0]?.total ?? 0,
  };
}

/**
 * Move a PENDING transfer to CANCELLED. Returns null when the transfer does not
 * exist or is no longer PENDING, so the caller can choose 404 vs 409.
 */
export async function markTransferCancelled(
  db: Db,
  id: string,
): Promise<TransferRow | null> {
  const updated = await db.query(
    `UPDATE transfers
     SET status = 'CANCELLED'
     WHERE id = $1 AND status = 'PENDING'
     RETURNING id`,
    [id],
  );

  if ((updated.rowCount ?? 0) === 0) {
    return null;
  }

  return findTransferById(db, id);
}
