import 'dotenv/config';
import pg from 'pg';
import { runMigrations } from '../src/migrate.js';

const DEFAULT_TEST_DATABASE_URL =
  'postgres://wiremit:wiremit@localhost:5432/wiremit_test';

function isMissingDatabase(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === '3D000'
  );
}

/** Create the test database on first run so `npm test` works on a fresh DB. */
async function ensureDatabase(connectionString: string): Promise<void> {
  const probe = new pg.Pool({ connectionString });

  try {
    await probe.query('SELECT 1');
    return;
  } catch (error) {
    if (!isMissingDatabase(error)) {
      throw error;
    }
  } finally {
    await probe.end();
  }

  const url = new URL(connectionString);
  const database = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (!database) {
    throw new Error(`Could not read a database name from ${connectionString}`);
  }

  const adminUrl = new URL(connectionString);
  adminUrl.pathname = '/postgres';

  const admin = new pg.Pool({ connectionString: adminUrl.toString() });

  try {
    const quoted = `"${database.replaceAll('"', '""')}"`;
    await admin.query(`CREATE DATABASE ${quoted}`);
  } finally {
    await admin.end();
  }
}

export default async function globalSetup(): Promise<void> {
  const connectionString = process.env.TEST_DATABASE_URL ?? DEFAULT_TEST_DATABASE_URL;
  process.env.DATABASE_URL = connectionString;

  await ensureDatabase(connectionString);

  const pool = new pg.Pool({ connectionString });

  try {
    await runMigrations(pool);
  } finally {
    await pool.end();
  }
}
