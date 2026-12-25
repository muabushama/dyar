import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  closeDatabase,
  connectDatabase,
  currentDatabaseMode,
  databasePoolStatsForTests,
  query,
  resetDatabaseStateForTests,
  setPoolFactoryForTests,
  switchDatabase,
  type PoolLike,
} from './db.ts';
import { REQUIRED_MIGRATIONS, assertRuntimeReady, connectRuntime, resetRuntimeReadyForTests } from './readiness.ts';
import { config } from './config.ts';

class FakePool implements PoolLike {
  ended = false;
  queries: string[] = [];

  async end(): Promise<void> {
    this.ended = true;
  }

  async query(text: string): Promise<{ rows: unknown[]; rowCount: number }> {
    if (this.ended) {
      throw new Error('Cannot use a pool after calling end on the pool');
    }
    this.queries.push(text);
    if (text.includes('current_user')) {
      return {
        rows: [{ db_user: 'dyar_runtime.jhifebtucmakeugwophu', can_create: false }],
        rowCount: 1,
      };
    }
    if (text.includes('dyar_schema_migrations')) {
      return { rows: REQUIRED_MIGRATIONS.map((version) => ({ version })), rowCount: REQUIRED_MIGRATIONS.length };
    }
    return { rows: [{ ok: 1 }], rowCount: 1 };
  }
}

async function main() {
  assert.ok(config.databaseRuntimeUrl, 'DATABASE_RUNTIME_URL is required for pool lifecycle tests');

  const pools: FakePool[] = [];
  setPoolFactoryForTests(() => {
    const pool = new FakePool();
    pools.push(pool);
    return pool;
  });
  resetDatabaseStateForTests();
  resetRuntimeReadyForTests();

  const concurrent = await Promise.all(Array.from({ length: 12 }, () => switchDatabase('runtime')));
  assert.equal(new Set(concurrent).size, 1);
  const afterInit = databasePoolStatsForTests();
  assert.equal(afterInit.createCount, 1);
  assert.equal(afterInit.endCount, 0);
  assert.equal(pools[0]?.ended, false);

  await Promise.all([assertRuntimeReady(), assertRuntimeReady(), connectRuntime(), query('select 1 as ok')]);
  assert.equal(databasePoolStatsForTests().endCount, 0);
  assert.equal(databasePoolStatsForTests().createCount, 1);

  for (let index = 0; index < 8; index += 1) {
    await connectRuntime();
    await assertRuntimeReady();
    await query('select 1 as ok');
  }
  assert.equal(databasePoolStatsForTests().endCount, 0, 'SSE reconnect must not end the runtime pool');
  assert.equal(currentDatabaseMode(), 'runtime');

  await closeDatabase();
  assert.equal(databasePoolStatsForTests().endCount, 1);
  assert.equal(pools[0]?.ended, true);
  await assert.rejects(() => query('select 1 as ok'), /closed|end on the pool/i);

  resetDatabaseStateForTests();
  resetRuntimeReadyForTests();
  await connectDatabase();
  assert.equal(databasePoolStatsForTests().createCount, 1);
  assert.equal(databasePoolStatsForTests().endCount, 0);

  if (config.databaseMigrationUrl) {
    await switchDatabase('migration');
    assert.equal(databasePoolStatsForTests().endCount, 1);
    await switchDatabase('runtime');
    assert.equal(databasePoolStatsForTests().endCount, 2);
    assert.equal(currentDatabaseMode(), 'runtime');
  }

  setPoolFactoryForTests(null);
  resetDatabaseStateForTests();
  resetRuntimeReadyForTests();

  const route = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../app/api/sync/events/route.ts'), 'utf8');
  assert.equal(route.includes('assertRuntimeReady'), false);
  assert.match(route, /RUNTIME_NOT_READY/);
  assert.match(route, /ensureDyarBackend/);

  console.log('database pool lifecycle tests passed');
}

void main();
