import { createApp } from './app.js';
import { config } from './config.js';
import { closeDatabase, switchDatabase } from './db.js';
import { runMigrations } from './migrate.js';
import { mapLegacyAccounts } from './auth/bootstrap.js';
import { seedAccountsIfEmpty } from './services/accounts.js';

async function main() {
  await switchDatabase('migration');
  await runMigrations();
  await seedAccountsIfEmpty();
  await mapLegacyAccounts();
  const mode = await switchDatabase('runtime');
  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`DYAR API listening on http://localhost:${config.port} (${mode} db)`);
  });

  const shutdown = async () => {
    server.close();
    await closeDatabase();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((error) => {
  console.error('Failed to start DYAR API', error);
  process.exit(1);
});
