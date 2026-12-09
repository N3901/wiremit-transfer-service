import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import pg from 'pg';
import { buildApp } from '../src/app.js';

export interface TestContext {
  pool: pg.Pool;
  app: FastifyInstance;
}

export interface Fixtures {
  customerId: string;
  recipientId: string;
}

export async function createTestContext(): Promise<TestContext> {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const app = await buildApp({ pool, logger: false });
  await app.ready();

  return { pool, app };
}

export async function closeTestContext(context: TestContext): Promise<void> {
  await context.app.close();
  await context.pool.end();
}

export async function resetDatabase(pool: pg.Pool): Promise<void> {
  await pool.query('TRUNCATE transfers, recipients, wallets, customers RESTART IDENTITY CASCADE');
}

export async function seedCustomer(
  pool: pg.Pool,
  options: { balanceCents?: number; name?: string; email?: string } = {},
): Promise<Fixtures> {
  const customerId = randomUUID();
  const recipientId = randomUUID();

  await pool.query(
    `INSERT INTO customers (id, name, email)
     VALUES ($1, $2, $3)`,
    [
      customerId,
      options.name ?? 'Test Customer',
      options.email ?? `test-${customerId}@example.com`,
    ],
  );

  await pool.query(
    `INSERT INTO wallets (customer_id, currency, balance_cents)
     VALUES ($1, 'USD', $2)`,
    [customerId, options.balanceCents ?? 1_000_000],
  );

  await pool.query(
    `INSERT INTO recipients (id, customer_id, name, account_number, bank_name)
     VALUES ($1, $2, $3, $4, $5)`,
    [recipientId, customerId, 'Test Recipient', '1234567890', 'Test Bank'],
  );

  return { customerId, recipientId };
}

/** Small helper for keeping test bodies readable. */
export async function walletBalance(pool: pg.Pool, customerId: string): Promise<number> {
  const result = await pool.query<{ balance_cents: number }>(
    'SELECT balance_cents FROM wallets WHERE customer_id = $1',
    [customerId],
  );

  return result.rows[0]?.balance_cents ?? -1;
}
