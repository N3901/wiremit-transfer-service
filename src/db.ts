import pg from 'pg';
import type { Pool } from 'pg';

const { Pool: PgPool } = pg;

export function createPool(connectionString: string): Pool {
  return new PgPool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
}
