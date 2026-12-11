import type { Pool, PoolClient } from 'pg';
import type { CustomerRow } from '../types.js';

export type Db = Pool | PoolClient;

const CUSTOMER_SELECT = `
  SELECT c.id,
         c.name,
         c.email,
         c.created_at,
         w.currency,
         w.balance_cents,
         w.updated_at AS wallet_updated_at
  FROM customers c
  LEFT JOIN wallets w ON w.customer_id = c.id
`;

export async function findCustomerById(db: Db, id: string): Promise<CustomerRow | null> {
  const result = await db.query<CustomerRow>(`${CUSTOMER_SELECT} WHERE c.id = $1`, [id]);
  return result.rows[0] ?? null;
}

export async function customerExists(db: Db, id: string): Promise<boolean> {
  const result = await db.query('SELECT 1 FROM customers WHERE id = $1', [id]);
  return (result.rowCount ?? 0) > 0;
}

export async function createCustomer(
  pool: Pool,
  input: { name: string; email: string; initialBalanceCents: number },
): Promise<CustomerRow> {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const inserted = await client.query<{ id: string }>(
      `INSERT INTO customers (name, email)
       VALUES ($1, $2)
       RETURNING id`,
      [input.name, input.email],
    );

    const customerId = inserted.rows[0]?.id;
    if (!customerId) {
      throw new Error('Customer insert returned no id.');
    }

    await client.query(
      `INSERT INTO wallets (customer_id, currency, balance_cents)
       VALUES ($1, 'USD', $2)`,
      [customerId, input.initialBalanceCents],
    );

    const customer = await findCustomerById(client, customerId);
    if (!customer) {
      throw new Error('Customer could not be loaded after insert.');
    }

    await client.query('COMMIT');
    return customer;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
