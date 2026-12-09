import type { Pool } from 'pg';
import type { RecipientRow } from '../types.js';
import type { Db } from './customers.js';

export async function createRecipient(
  pool: Pool,
  input: {
    customerId: string;
    name: string;
    accountNumber: string;
    bankName: string;
  },
): Promise<RecipientRow> {
  const result = await pool.query<RecipientRow>(
    `INSERT INTO recipients (customer_id, name, account_number, bank_name)
     VALUES ($1, $2, $3, $4)
     RETURNING id, customer_id, name, account_number, bank_name, created_at`,
    [input.customerId, input.name, input.accountNumber, input.bankName],
  );

  const recipient = result.rows[0];
  if (!recipient) {
    throw new Error('Recipient insert returned no row.');
  }

  return recipient;
}

export async function listRecipients(db: Db, customerId: string): Promise<RecipientRow[]> {
  const result = await db.query<RecipientRow>(
    `SELECT id, customer_id, name, account_number, bank_name, created_at
     FROM recipients
     WHERE customer_id = $1
     ORDER BY created_at DESC, id DESC`,
    [customerId],
  );

  return result.rows;
}

export async function recipientBelongsToCustomer(
  db: Db,
  recipientId: string,
  customerId: string,
): Promise<boolean> {
  const result = await db.query(
    'SELECT 1 FROM recipients WHERE id = $1 AND customer_id = $2',
    [recipientId, customerId],
  );

  return (result.rowCount ?? 0) > 0;
}
