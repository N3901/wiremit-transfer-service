import 'dotenv/config';
import { loadConfig } from '../src/config.js';
import { createPool } from '../src/db.js';
import { runMigrations } from '../src/migrate.js';

/**
 * Fixed ids so the bundled demo page can load the account without a login step.
 * The seed is idempotent: the demo wallet starts at USD 10,000.00 but an
 * existing balance is never overwritten on restart.
 */
export const DEMO_CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';
export const DEMO_CUSTOMER_EMAIL = 'demo@wiremit.test';
export const DEMO_RECIPIENT_ONE_ID = '22222222-2222-4222-8222-222222222222';
export const DEMO_RECIPIENT_TWO_ID = '33333333-3333-4333-8333-333333333333';

const config = loadConfig();
const pool = createPool(config.databaseUrl);

try {
  await runMigrations(pool);

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    await client.query(
      `INSERT INTO customers (id, name, email)
       VALUES ($1, $2, $3)
       ON CONFLICT (id) DO UPDATE
       SET name = EXCLUDED.name, email = EXCLUDED.email`,
      [DEMO_CUSTOMER_ID, 'Demo Customer', DEMO_CUSTOMER_EMAIL],
    );

    await client.query(
      `INSERT INTO wallets (customer_id, currency, balance_cents)
       VALUES ($1, 'USD', $2)
       ON CONFLICT (customer_id) DO NOTHING`,
      [DEMO_CUSTOMER_ID, 1_000_000],
    );

    const recipients = [
      [DEMO_RECIPIENT_ONE_ID, 'Amara Okafor', '0123456789', 'Horizon Bank'],
      [DEMO_RECIPIENT_TWO_ID, 'Liam Chen', '9876543210', 'North Star Credit Union'],
    ] as const;

    for (const [id, name, accountNumber, bankName] of recipients) {
      await client.query(
        `INSERT INTO recipients (id, customer_id, name, account_number, bank_name)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id) DO UPDATE
         SET name = EXCLUDED.name,
             account_number = EXCLUDED.account_number,
             bank_name = EXCLUDED.bank_name`,
        [id, DEMO_CUSTOMER_ID, name, accountNumber, bankName],
      );
    }

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }

  console.log('Seeded demo customer and recipients.');
  console.log(`  customer: ${DEMO_CUSTOMER_ID}`);
  console.log(`  wallet:   USD 10,000.00`);
} catch (error) {
  console.error('Seed failed:', error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
