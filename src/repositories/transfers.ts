import type { Pool } from 'pg';
import type { TransferRow } from '../types.js';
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

export async function listTransfers(
  pool: Pool,
  input: { customerId: string; limit: number; offset: number },
): Promise<{ transfers: TransferRow[]; total: number }> {
  const [transfers, count] = await Promise.all([
    pool.query<TransferRow>(
      `${TRANSFER_SELECT}
       WHERE t.customer_id = $1
       ORDER BY t.created_at DESC, t.id DESC
       LIMIT $2 OFFSET $3`,
      [input.customerId, input.limit, input.offset],
    ),
    pool.query<{ total: number }>(
      'SELECT count(*)::int AS total FROM transfers WHERE customer_id = $1',
      [input.customerId],
    ),
  ]);

  return {
    transfers: transfers.rows,
    total: count.rows[0]?.total ?? 0,
  };
}
