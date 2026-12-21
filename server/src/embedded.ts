import { createApp } from './app.js';
import { config } from './config.js';
import { closeDatabase, connectDatabase } from './db.js';
import { runMigrations } from './migrate.js';
import { mapLegacyAccounts } from './auth/bootstrap.js';
import { seedAccountsIfEmpty } from './services/accounts.js';

let started = false;

export async function startEmbeddedApi(): Promise<void> {
  if (started) {
    return;
  }
  started = true;

  const mode = await connectDatabase();
  await runMigrations();
  await seedAccountsIfEmpty();
  await mapLegacyAccounts();
  const app = createApp();

  await new Promise<void>((resolve, reject) => {
    const server = app.listen(config.port, '127.0.0.1', () => {
      console.log(`DYAR API embedded on 127.0.0.1:${config.port} (${mode} db)`);
      resolve();
    });
    server.on('error', reject);

    const shutdown = async () => {
      server.close();
      await closeDatabase();
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  });
}
