import 'dotenv/config';
import { loadConfig } from '../src/config.js';
import { createPool } from '../src/db.js';
import { runMigrations } from '../src/migrate.js';

const config = loadConfig();
const pool = createPool(config.databaseUrl);

try {
  const applied = await runMigrations(pool);

  if (applied.length === 0) {
    console.log('No pending migrations.');
  } else {
    console.log('Applied migrations:');
    for (const file of applied) {
      console.log(`  - ${file}`);
    }
  }
} catch (error) {
  console.error('Migration failed:', error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
