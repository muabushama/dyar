import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { publishFromHttpPath, publishSyncChange, subscribeSyncChange, SYNC_BUS_KEY } from './bus.ts';
import { bindRequestSyncContext, noteCommittedSync } from './context.ts';
import type { SyncChange } from './families.ts';
import { startSseSession } from './sse.ts';
import { parseMutationId } from './mutation-id.ts';
import type { AuthUser } from '../auth/types.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');

function user(): AuthUser {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    username: 'root',
    arName: 'r',
    enName: 'r',
    email: null,
    phone: '',
    departmentId: null,
    isActive: true,
    loginEnabled: true,
    mustResetPassword: false,
    lastLoginAt: null,
    roles: [],
    grants: [],
    denials: [],
    sessionId: 's',
    isRoot: true,
    effectivePermissions: ['customers.read'],
    scopes: [{ id: '1', scopeType: 'all_resources', resourceId: null }],
  };
}

async function main() {
  assert.equal(parseMutationId('short'), undefined);
  assert.equal(parseMutationId('mutation-id-from-client-01'), 'mutation-id-from-client-01');

  const route = readFileSync(join(root, 'app/api/sync/events/route.ts'), 'utf8');
  assert.match(route, /ensureDyarBackend/);
  assert.match(route, /server\/src\/sync\/sse/);
  const backend = readFileSync(join(root, 'lib/dyar-backend.ts'), 'utf8');
  assert.match(backend, /createApp/);
  const adapter = readFileSync(join(root, 'server/src/app.ts'), 'utf8');
  assert.match(adapter, /publishFromHttpPath/);

  const seen: string[] = [];
  const stop = subscribeSyncChange((change) => seen.push(change.revision));
  publishFromHttpPath('/api/crm/customers', 200, 'POST', 'client-mutation-id-0001');
  assert.deepEqual(seen, ['client-mutation-id-0001']);
  stop();

  bindRequestSyncContext();
  noteCommittedSync({
    assigneeUserId: '22222222-2222-4222-8222-222222222222',
    resourceId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  });
  let published: SyncChange | null = null;
  const stopCommitted = subscribeSyncChange((change) => {
    published = change;
  });
  publishFromHttpPath('/api/crm/customers', 201, 'POST', 'committed-assignee-mutation-01');
  stopCommitted();
  assert.equal(published?.assigneeUserId, '22222222-2222-4222-8222-222222222222');
  assert.equal(published?.resourceId, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  assert.equal(published?.visibility, 'restricted');
  bindRequestSyncContext();
  let unscoped: SyncChange | null = null;
  const stopUnscoped = subscribeSyncChange((change) => {
    unscoped = change;
  });
  publishFromHttpPath('/api/crm/customers', 201, 'POST', 'no-assignee-mutation-00002');
  stopUnscoped();
  assert.equal(unscoped?.assigneeUserId, null);

  const chunks: string[] = [];
  const cleanup = startSseSession(user(), 'token', (chunk) => chunks.push(chunk), () => undefined);
  publishSyncChange({
    families: ['/api/crm/customers'],
    revision: 'shared-bus-revision-01',
    visibility: 'all',
  });
  cleanup();
  assert.ok(chunks.some((chunk) => chunk.includes('shared-bus-revision-01')));

  const globalState = globalThis as typeof globalThis & { [SYNC_BUS_KEY]?: Set<unknown> };
  assert.equal(globalState[SYNC_BUS_KEY], (globalThis as typeof globalThis & { [SYNC_BUS_KEY]?: Set<unknown> })[SYNC_BUS_KEY]);

  console.log('sync bus tests passed');
}

void main();
