/**
 * Apply additive migrations to a loopback database named dyar_isolated_test or dyar_hr_dev.
 * Never uses production DATABASE_MIGRATION_URL.
 */
import { closeDatabase, query } from '../src/db.ts';
import { runMigrations } from '../src/migrate.ts';
import {
  ISOLATED_MIGRATE_URL_ENV,
  ISOLATED_TEST_FLAG,
  attachIsolatedMigrateDatabase,
  detachIsolatedTestDatabase,
} from '../src/sync/isolated-test-database.ts';

async function ensureIsolatedStubRoles(): Promise<void> {
  await query(`
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        CREATE ROLE anon NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        CREATE ROLE authenticated NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
      END IF;
    END
    $$;
  `);
}

async function main() {
  if (process.env[ISOLATED_TEST_FLAG] !== '1') {
    throw new Error(
      `Set ${ISOLATED_TEST_FLAG}=1 and ${ISOLATED_MIGRATE_URL_ENV} to a loopback dyar_isolated_test or dyar_hr_dev URL.`
    );
  }
  attachIsolatedMigrateDatabase();
  await ensureIsolatedStubRoles();
  const result = await runMigrations();
  console.log(JSON.stringify({ ok: true, isolated: true, ...result }, null, 2));
  await detachIsolatedTestDatabase();
}

main().catch(async (error) => {
  console.error(error instanceof Error ? error.message : error);
  await closeDatabase().catch(() => undefined);
  process.exit(1);
});
