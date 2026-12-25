import assert from 'node:assert/strict';
import { expandFamilies, isRegisteredFamily, RESOURCE_FAMILIES } from './registry.ts';
import { syncAudienceFromUserId } from './broadcast.ts';
import {
  invalidateQueryCache,
  peekQueryCache,
  queryCacheGeneration,
  resetQueryCacheForTests,
  setQueryCache,
  setQueryCacheIdentity,
  subscribeQueryCache,
  withQueryCache,
} from '../query-cache.ts';
import {
  isOwnMutationEcho,
  rememberMutationId,
  sessionCacheIdentity,
  scopesChanged,
  shouldCatchupWhileSseConnected,
  type MutationIds,
} from './correlation.ts';
import { createRequestGuard } from './request-guard.ts';
import { decideSyncInvalidate } from './use-resource-sync.ts';
import {
  applyRemoteSyncForTests,
  handleIncomingSyncMessageForTests,
  markLocalMutation,
  setSyncAuthHandler,
  sseOpenAttemptsForTests,
  startSyncCoordinator,
  stopSyncCoordinator,
  subscribeSyncApply,
  type SyncApplyEvent,
} from './coordinator.ts';
import { hrefForCrmTab, hrefForModule, hrefForProject, parseAppLocation } from '../nav/routes.ts';

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const expanded = expandFamilies([RESOURCE_FAMILIES.customers]);
  assert.ok(expanded.includes(RESOURCE_FAMILIES.leads));
  assert.equal(isRegisteredFamily('/api/crm/customers'), true);
  assert.equal(isRegisteredFamily('/api/unknown-module'), false);
  assert.equal(isRegisteredFamily('/api/tech'), false);

  const a = syncAudienceFromUserId('user-1');
  const b = syncAudienceFromUserId('user-1');
  const c = syncAudienceFromUserId('user-2');
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.equal(a.includes('user-1'), false);

  resetQueryCacheForTests();
  let events = 0;
  const stop = subscribeQueryCache((event) => {
    if (event.type === 'invalidate' && event.family === '/api/crm/leads') events += 1;
  });
  invalidateQueryCache('/api/crm/leads');
  assert.equal(events, 1);
  assert.ok(queryCacheGeneration() >= 0);
  stop();

  const store: MutationIds = new Map();
  rememberMutationId(store, 'local-1', 1_000);
  assert.equal(isOwnMutationEcho(store, 'local-1', 1_500), true);
  assert.equal(isOwnMutationEcho(store, 'other-employee', 1_500), false);
  assert.equal(isOwnMutationEcho(store, undefined, 1_500), false);

  assert.equal(
    shouldCatchupWhileSseConnected({
      sseConnected: true,
      lastSseAt: 10_000,
      now: 10_500,
      hidden: false,
      catchupWhileConnected: true,
      heartbeatStaleMs: 45_000,
    }),
    true
  );
  assert.equal(
    shouldCatchupWhileSseConnected({
      sseConnected: true,
      lastSseAt: 10_000,
      now: 10_500,
      hidden: false,
      catchupWhileConnected: false,
      heartbeatStaleMs: 45_000,
    }),
    false
  );
  assert.equal(
    shouldCatchupWhileSseConnected({
      sseConnected: true,
      lastSseAt: 10_000,
      now: 80_000,
      hidden: false,
      catchupWhileConnected: false,
      heartbeatStaleMs: 45_000,
    }),
    true
  );

  const unrestricted = sessionCacheIdentity({
    id: 'u1',
    permissions: ['customers.read'],
    scopes: [{ scopeType: 'all_resources' }],
  });
  const scoped = sessionCacheIdentity({
    id: 'u1',
    permissions: ['customers.read'],
    scopes: [{ scopeType: 'assigned_projects', resourceId: 'p1' }],
  });
  assert.notEqual(unrestricted, scoped);
  assert.equal(
    scopesChanged([{ scopeType: 'all_resources' }], [{ scopeType: 'selected_warehouses', resourceId: 'w1' }]),
    true
  );

  const guard = createRequestGuard();
  guard.setSession('session-a');
  const first = guard.next();
  const second = guard.next();
  assert.equal(guard.isLive(first), false);
  assert.equal(guard.isLive(second), true);
  guard.setSession('session-b');
  assert.equal(guard.isLive(second), false);

  assert.equal(decideSyncInvalidate({ dirty: true, visible: true }), 'conflict');
  assert.equal(decideSyncInvalidate({ dirty: false, visible: false }), 'defer');
  assert.equal(decideSyncInvalidate({ dirty: false, visible: true }), 'reload');

  stopSyncCoordinator();
  const received: SyncApplyEvent[] = [];
  const unsub = subscribeSyncApply((event) => received.push(event));
  markLocalMutation('/api/crm/customers');
  applyRemoteSyncForTests(['/api/crm/campaigns'], 'remote-within-1200ms');
  await delay(80);
  const families = received.flatMap((event) => event.families);
  assert.ok(families.includes(RESOURCE_FAMILIES.customers) || families.includes(RESOURCE_FAMILIES.campaigns));
  assert.ok(families.includes(RESOURCE_FAMILIES.campaigns), 'unrelated remote mutation must not be dropped');
  received.length = 0;
  applyRemoteSyncForTests(['/api/crm/campaigns'], 'repeat-1');
  applyRemoteSyncForTests(['/api/crm/campaigns'], 'repeat-2');
  await delay(80);
  assert.ok(received.some((event) => event.families.includes(RESOURCE_FAMILIES.campaigns) && event.fresh));
  unsub();

  startSyncCoordinator('user-nav');
  const opens = sseOpenAttemptsForTests();
  startSyncCoordinator('user-nav');
  assert.equal(sseOpenAttemptsForTests(), opens, 'module navigation must not reopen SSE for the same session');
  stopSyncCoordinator();

  let authReason: string | null = null;
  setSyncAuthHandler((reason) => {
    authReason = reason;
  });
  handleIncomingSyncMessageForTests({ kind: 'logout' });
  assert.equal(authReason, 'logout');
  setSyncAuthHandler(null);

  resetQueryCacheForTests();
  setQueryCacheIdentity('user-a');
  setQueryCache('/api/crm/customers', { items: ['cached'] });
  assert.equal(peekQueryCache<{ items: string[] }>('/api/crm/customers')?.value.items[0], 'cached');
  invalidateQueryCache();
  assert.equal(peekQueryCache('/api/crm/customers'), undefined);
  const fresh = await withQueryCache('/api/crm/customers', async () => ({ items: ['fresh'] }));
  assert.deepEqual(fresh, { items: ['fresh'] });

  assert.equal(hrefForModule('sales'), '/crm');
  assert.equal(hrefForCrmTab('profile', '11111111-1111-4111-8111-111111111111'), '/crm/customers/11111111-1111-4111-8111-111111111111');
  assert.equal(hrefForCrmTab('campaigns', '11111111-1111-4111-8111-111111111111'), '/crm/campaigns/11111111-1111-4111-8111-111111111111');
  assert.equal(hrefForProject('11111111-1111-4111-8111-111111111111'), '/projects/11111111-1111-4111-8111-111111111111');
  const restored = parseAppLocation('/crm/customers/11111111-1111-4111-8111-111111111111');
  assert.equal(restored.crmTab, 'profile');
  assert.equal(restored.recordId, '11111111-1111-4111-8111-111111111111');
  assert.equal(restored.valid, true);

  console.log('sync tests passed');
}

void main();
