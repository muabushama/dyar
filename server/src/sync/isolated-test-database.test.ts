import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AUTHORIZED_PROJECT_REF, RETIRED_PROJECT_REF } from '../project.ts';
import {
  ISOLATED_TEST_DATABASE_NAME,
  ISOLATED_TEST_FLAG,
  ISOLATED_TEST_URL_ENV,
  LOCAL_DEV_DATABASE_NAME,
  assertIsolatedLiveIdentity,
  assertIsolatedMigrateUrl,
  assertIsolatedTestDatabaseAuthorized,
  assertIsolatedTestDatabaseUrl,
  assertLocalLoopbackRuntimeUrl,
  isolatedRuntimeEnabled,
  isLoopbackHost,
} from './isolated-test-database.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const isolatedUrl = `postgresql://dyar_runtime:x@127.0.0.1:5432/${ISOLATED_TEST_DATABASE_NAME}`;

function env(partial: Record<string, string | undefined>): NodeJS.ProcessEnv {
  return { ...partial } as NodeJS.ProcessEnv;
}

async function main() {
  const packageJson = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
  assert.equal(
    packageJson.scripts['test:cache'].includes('assignee-dispatch.test.ts'),
    false,
    'database-writing assignee-dispatch tests must not run in test:cache'
  );
  assert.ok(packageJson.scripts['test:assignee-dispatch']?.includes('assignee-dispatch.test.ts'));

  assert.equal(isLoopbackHost('localhost'), true);
  assert.equal(isLoopbackHost('127.0.0.1'), true);
  assert.equal(isLoopbackHost('127.0.0.1/32'), true);
  assert.equal(isLoopbackHost('::1'), true);
  assert.equal(isLoopbackHost('::ffff:127.0.0.1'), true);
  assert.equal(isLoopbackHost('::ffff:127.0.0.1/128'), true);
  assert.equal(isLoopbackHost('127.example.com'), false);
  assert.equal(isLoopbackHost('127.0.0.1.evil.com'), false);
  assert.equal(isLoopbackHost('192.168.1.10'), false);
  assert.equal(isLoopbackHost('10.0.0.1'), false);
  const allowed = assertIsolatedTestDatabaseUrl(isolatedUrl);
  assert.equal(allowed.database, ISOLATED_TEST_DATABASE_NAME);
  assert.equal(allowed.user, 'dyar_runtime');

  assert.throws(
    () =>
      assertIsolatedTestDatabaseUrl(
        `postgresql://dyar_runtime.${AUTHORIZED_PROJECT_REF}:x@aws-1-eu-west-1.pooler.supabase.com:5432/postgres`
      ),
    /production DYAR database/
  );
  assert.throws(
    () =>
      assertIsolatedTestDatabaseUrl(
        `postgresql://dyar_runtime.${RETIRED_PROJECT_REF}:x@aws-1-eu-west-1.pooler.supabase.com:5432/postgres`
      ),
    /retired/
  );
  assert.throws(
    () => assertIsolatedTestDatabaseUrl('postgresql://dyar_runtime:x@db.icheck.example:5432/dyar_isolated_test'),
    /icheck|loopback|Supabase/
  );
  assert.throws(
    () => assertIsolatedTestDatabaseUrl(`postgresql://dyar_runtime:x@192.168.1.10:5432/${ISOLATED_TEST_DATABASE_NAME}`),
    /loopback/
  );
  assert.throws(
    () =>
      assertIsolatedTestDatabaseUrl(`postgresql://dyar_runtime:x@127.example.com:5432/${ISOLATED_TEST_DATABASE_NAME}`),
    /loopback/
  );
  assert.throws(
    () => assertIsolatedTestDatabaseUrl(`postgresql://dyar_runtime:x@example.com:5432/${ISOLATED_TEST_DATABASE_NAME}`),
    /loopback/
  );
  assert.throws(
    () => assertIsolatedTestDatabaseUrl('postgresql://dyar_runtime:x@127.0.0.1:5432/postgres'),
    /database name/
  );
  assert.throws(
    () => assertIsolatedTestDatabaseUrl(`postgresql://postgres:x@127.0.0.1:5432/${ISOLATED_TEST_DATABASE_NAME}`),
    /dyar_runtime/
  );
  assert.equal(
    assertIsolatedMigrateUrl(`postgresql://postgres:x@127.0.0.1:5432/${ISOLATED_TEST_DATABASE_NAME}`).user,
    'postgres'
  );
  assert.equal(
    assertIsolatedMigrateUrl(`postgresql://postgres:x@127.0.0.1:5433/${LOCAL_DEV_DATABASE_NAME}`).database,
    LOCAL_DEV_DATABASE_NAME
  );
  assert.equal(
    assertLocalLoopbackRuntimeUrl(`postgresql://dyar_runtime:x@127.0.0.1:5433/${LOCAL_DEV_DATABASE_NAME}`).database,
    LOCAL_DEV_DATABASE_NAME
  );
  assert.equal(
    assertLocalLoopbackRuntimeUrl(`postgresql://dyar_runtime:x@127.0.0.1:5432/${ISOLATED_TEST_DATABASE_NAME}`).database,
    ISOLATED_TEST_DATABASE_NAME
  );
  assert.throws(
    () => assertIsolatedTestDatabaseUrl(`postgresql://dyar_runtime:x@127.0.0.1:5433/${LOCAL_DEV_DATABASE_NAME}`),
    /database name/
  );
  assert.throws(
    () => assertLocalLoopbackRuntimeUrl('postgresql://dyar_runtime:x@127.0.0.1:5433/postgres'),
    /database name/
  );
  assert.throws(
    () =>
      assertLocalLoopbackRuntimeUrl(
        `postgresql://dyar_runtime.${AUTHORIZED_PROJECT_REF}:x@aws-1-eu-west-1.pooler.supabase.com:5432/postgres`
      ),
    /production|retired|loopback|Supabase/
  );
  assert.throws(
    () =>
      assertIsolatedMigrateUrl(
        `postgresql://postgres.${AUTHORIZED_PROJECT_REF}:x@aws-1-eu-west-1.pooler.supabase.com:5432/postgres`
      ),
    /production|Supabase|loopback/
  );

  assert.throws(() => assertIsolatedTestDatabaseAuthorized(env({})), /DYAR_ISOLATED_TEST_DATABASE=1/);
  assert.throws(
    () => assertIsolatedTestDatabaseAuthorized(env({ [ISOLATED_TEST_FLAG]: '1' })),
    /DYAR_ISOLATED_TEST_DATABASE_URL/
  );
  assert.throws(
    () =>
      assertIsolatedTestDatabaseAuthorized(
        env({
          [ISOLATED_TEST_FLAG]: 'true',
          [ISOLATED_TEST_URL_ENV]: isolatedUrl,
        })
      ),
    /DYAR_ISOLATED_TEST_DATABASE=1/
  );
  assert.throws(
    () =>
      assertIsolatedTestDatabaseAuthorized(
        env({
          NODE_ENV: 'production',
          [ISOLATED_TEST_FLAG]: '1',
          [ISOLATED_TEST_URL_ENV]: isolatedUrl,
        })
      ),
    /NODE_ENV=production/
  );
  assert.equal(
    assertIsolatedTestDatabaseAuthorized(
      env({
        [ISOLATED_TEST_FLAG]: '1',
        [ISOLATED_TEST_URL_ENV]: isolatedUrl,
        DATABASE_RUNTIME_URL: isolatedUrl,
      })
    ),
    isolatedUrl,
    'local isolated API may use the same loopback runtime URL as tests'
  );
  assert.throws(
    () =>
      assertIsolatedTestDatabaseAuthorized(
        env({
          [ISOLATED_TEST_FLAG]: '1',
          [ISOLATED_TEST_URL_ENV]: isolatedUrl,
          DATABASE_RUNTIME_URL: isolatedUrl,
          NODE_ENV: 'production',
        })
      ),
    /NODE_ENV=production/
  );
  assert.equal(
    assertIsolatedTestDatabaseAuthorized(
      env({
        [ISOLATED_TEST_FLAG]: '1',
        [ISOLATED_TEST_URL_ENV]: isolatedUrl,
        DATABASE_RUNTIME_URL: `postgresql://dyar_runtime.${AUTHORIZED_PROJECT_REF}:x@aws-1-eu-west-1.pooler.supabase.com:5432/postgres`,
      })
    ),
    isolatedUrl
  );
  assert.equal(isolatedRuntimeEnabled(env({ [ISOLATED_TEST_FLAG]: '1' })), true);
  assert.equal(isolatedRuntimeEnabled(env({ [ISOLATED_TEST_FLAG]: '1', NODE_ENV: 'production' })), false);
  assert.equal(isolatedRuntimeEnabled(env({})), false);

  assert.doesNotThrow(() =>
    assertIsolatedLiveIdentity({
      db_name: ISOLATED_TEST_DATABASE_NAME,
      db_user: 'dyar_runtime',
      server_addr: '127.0.0.1',
    })
  );
  assert.throws(
    () =>
      assertIsolatedLiveIdentity({
        db_name: 'postgres',
        db_user: 'dyar_runtime',
        server_addr: '127.0.0.1',
      }),
    /database name/
  );
  assert.throws(
    () =>
      assertIsolatedLiveIdentity({
        db_name: ISOLATED_TEST_DATABASE_NAME,
        db_user: `dyar_runtime.${AUTHORIZED_PROJECT_REF}`,
        server_addr: '127.0.0.1',
      }),
    /not isolated/
  );
  assert.throws(
    () =>
      assertIsolatedLiveIdentity({
        db_name: ISOLATED_TEST_DATABASE_NAME,
        db_user: 'dyar_runtime',
        server_addr: '10.0.0.8',
      }),
    /loopback/
  );

  console.log('isolated test database guard tests passed');
}

void main();
