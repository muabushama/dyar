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
  armReconnectBackoffForTests,
  handleIncomingSyncMessageForTests,
  handleSseTerminalForTests,
  lastLocalBroadcastForTests,
  markLocalMutation,
  queueCatchupForTests,
  reconnectTimerArmedForTests,
  requestVisibleReconcile,
  runReconnectCatchupForTests,
  setResolvedSyncModeForTests,
  setSseCircuitUntilForTests,
  setSyncAuthHandler,
  setSyncCatchupPolicy,
  simulateVisibilityForTests,
  sseCircuitOpenForTests,
  sseOpenAttemptsForTests,
  startSyncCoordinator,
  stopSyncCoordinator,
  subscribeSyncApply,
  tickHeartbeatWatchdogForTests,
  type SyncApplyEvent,
} from './coordinator.ts';
import { registerVisibleFamilies } from './visible-families.ts';
import { openStatusAwareSse } from './sse-fetch.ts';
import { bumpSyncEpoch } from './session-epoch.ts';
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
  assert.equal(isRegisteredFamily('/api/tech/overview'), true);
  assert.equal(isRegisteredFamily('/api/tech/surveys'), true);
  assert.equal(isRegisteredFamily('/api/tech/drawings'), true);
  assert.equal(isRegisteredFamily('/api/tech/requirements'), true);
  assert.equal(isRegisteredFamily('/api/tech/workspaces'), true);
  assert.equal(isRegisteredFamily('/api/tech/boq'), true);
  assert.equal(RESOURCE_FAMILIES.techSurveys, '/api/tech/surveys');
  assert.notEqual(RESOURCE_FAMILIES.techSurveys, RESOURCE_FAMILIES.techBoq);
  assert.equal(isRegisteredFamily('/api/quotes/overview'), true);
  assert.equal(isRegisteredFamily('/api/quotes/quotations'), true);
  assert.equal(RESOURCE_FAMILIES.quotesOverview, '/api/quotes/overview');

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
      now: 10_500,
      hidden: false,
      catchupWhileConnected: false,
      heartbeatStaleMs: 45_000,
      force: true,
    }),
    true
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
  const live = guard.next();
  bumpSyncEpoch();
  assert.equal(guard.isLive(live), false, 'previous session in-flight tokens must die');

  assert.equal(decideSyncInvalidate({ dirty: true, visible: true }), 'conflict');
  assert.equal(decideSyncInvalidate({ dirty: false, visible: false }), 'defer');
  assert.equal(decideSyncInvalidate({ dirty: false, visible: true }), 'reload');

  stopSyncCoordinator();
  const received: SyncApplyEvent[] = [];
  const unsub = subscribeSyncApply((event) => received.push(event));
  const localOnly = markLocalMutation('/api/crm/customers');
  await delay(80);
  assert.ok(
    received.some((event) => event.source === 'local' && event.families.includes(RESOURCE_FAMILIES.customers)),
    'a local mutation alone must notify subscribers'
  );
  assert.equal(lastLocalBroadcastForTests()?.mutationId, localOnly);
  assert.ok(lastLocalBroadcastForTests()?.families.includes(RESOURCE_FAMILIES.customers));
  const afterLocal = received.length;
  applyRemoteSyncForTests(['/api/crm/customers'], localOnly);
  await delay(80);
  assert.equal(received.length, afterLocal, 'SSE echo of the same mutation id must be suppressed');

  applyRemoteSyncForTests(['/api/crm/campaigns'], 'remote-within-1200ms');
  await delay(80);
  assert.ok(
    received.some((event) => event.families.includes(RESOURCE_FAMILIES.campaigns)),
    'unrelated remote mutation must not be dropped'
  );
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

  setSyncCatchupPolicy(false);
  let revisionFetches = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    if (String(input).includes('/api/sync/revision')) {
      revisionFetches += 1;
      return new Response(JSON.stringify({ conservative: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return originalFetch(input as RequestInfo);
  }) as typeof fetch;
  const catchupEvents: SyncApplyEvent[] = [];
  const stopCatchupWatch = subscribeSyncApply((event) => catchupEvents.push(event));
  await runReconnectCatchupForTests();
  await delay(80);
  globalThis.fetch = originalFetch;
  assert.ok(revisionFetches >= 1, 'reconnect may read the conservative revision endpoint');
  assert.equal(
    catchupEvents.filter((event) => event.source === 'catchup').length,
    0,
    'empty conservative revision must not refetch all business data'
  );
  stopCatchupWatch();
  stopSyncCoordinator();

  let terminal: string | null = null;
  const abort204 = new AbortController();
  const prevFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(null, { status: 204 })) as typeof fetch;
  openStatusAwareSse(
    'http://localhost/api/sync/events',
    {
      onHello: () => undefined,
      onEvent: () => undefined,
      onTerminal: (kind) => {
        terminal = kind;
      },
      onDisconnect: () => undefined,
    },
    abort204.signal
  );
  await delay(50);
  globalThis.fetch = prevFetch;
  abort204.abort();
  assert.equal(terminal, 'disabled', 'HTTP 204 must be visible to the client; EventSource cannot provide this');

  resetQueryCacheForTests();
  const unreg = registerVisibleFamilies(['/api/crm/customers']);
  const recon: SyncApplyEvent[] = [];
  const stopRecon = subscribeSyncApply((event) => recon.push(event));
  startSyncCoordinator('gap-user');
  requestVisibleReconcile();
  await delay(80);
  assert.ok(
    recon.some((event) => event.source === 'catchup' && event.families.includes('/api/crm/customers')),
    'after a gap, only currently visible families reconcile once'
  );
  stopRecon();
  unreg();
  stopSyncCoordinator();

  resetQueryCacheForTests();
  let identityEvents = 0;
  let clearEvents = 0;
  const stopCacheWatch = subscribeQueryCache((event) => {
    if (event.type === 'identity') identityEvents += 1;
    if (event.type === 'clear') clearEvents += 1;
  });
  const loopEvents: SyncApplyEvent[] = [];
  const stopLoopWatch = subscribeSyncApply((event) => loopEvents.push(event));
  startSyncCoordinator('storm-user');
  queueCatchupForTests();
  await delay(120);
  assert.equal(identityEvents, 0, 'global catch-up must not emit an identity event');
  assert.equal(loopEvents.length, 0, 'empty catch-up must terminate without scheduling resource reloads');
  invalidateQueryCache();
  await delay(80);
  assert.equal(identityEvents, 0, 'global cache clear is not an authentication identity change');
  assert.equal(clearEvents, 1);
  stopCacheWatch();
  stopLoopWatch();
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

  stopSyncCoordinator();
  setResolvedSyncModeForTests('sse');
  const attemptsBeforeBackoff = sseOpenAttemptsForTests();
  armReconnectBackoffForTests(60_000);
  assert.equal(reconnectTimerArmedForTests(), true);
  simulateVisibilityForTests();
  assert.equal(reconnectTimerArmedForTests(), true, 'visibility must not clear a scheduled Retry-After or backoff');
  assert.equal(sseOpenAttemptsForTests(), attemptsBeforeBackoff);

  handleSseTerminalForTests('rateLimit', 429, 45_000);
  assert.equal(reconnectTimerArmedForTests(), true);
  const attemptsAfter429 = sseOpenAttemptsForTests();
  simulateVisibilityForTests();
  assert.equal(reconnectTimerArmedForTests(), true);
  assert.equal(sseOpenAttemptsForTests(), attemptsAfter429);

  stopSyncCoordinator();
  setResolvedSyncModeForTests('sse');
  setSseCircuitUntilForTests(Date.now() + 15 * 60_000);
  const attemptsBeforeCircuit = sseOpenAttemptsForTests();
  simulateVisibilityForTests();
  assert.equal(sseCircuitOpenForTests(), true);
  assert.equal(sseOpenAttemptsForTests(), attemptsBeforeCircuit, 'visibility must not reopen a terminal circuit');
  assert.equal(reconnectTimerArmedForTests(), false);

  stopSyncCoordinator();
  setResolvedSyncModeForTests('sse');
  const attemptsBeforeWatchdog = sseOpenAttemptsForTests();
  tickHeartbeatWatchdogForTests();
  assert.equal(reconnectTimerArmedForTests(), true, 'stale heartbeat must schedule a reconnect without business polling');
  assert.equal(sseOpenAttemptsForTests(), attemptsBeforeWatchdog);
  stopSyncCoordinator();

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
