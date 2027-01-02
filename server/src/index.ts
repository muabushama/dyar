import { createApp } from './app.js';
import { config } from './config.js';
import { closeDatabase } from './db.js';
import { assertRuntimeReady } from './readiness.js';

async function main() {
  const ready = await assertRuntimeReady();
  const app = createApp();
  const server = app.listen(config.port, '0.0.0.0', () => {
    console.log(`DYAR API listening on http://0.0.0.0:${config.port} (${ready.mode} db)`);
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
