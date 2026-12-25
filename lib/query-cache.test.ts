import assert from 'node:assert/strict';
import {
  cacheFamily,
  invalidateMutationFamily,
  invalidateQueryCache,
  peekQueryCache,
  resetQueryCacheForTests,
  setQueryCache,
  setQueryCacheIdentity,
  shouldCacheGet,
  ttlMsFor,
  withQueryCache,
} from './query-cache.ts';
import { moduleNeedsErpState, OWN_API_MODULES } from './erp-state.ts';

async function main() {
  resetQueryCacheForTests();

  assert.equal(shouldCacheGet('/api/crm/leads?q=a'), true);
  assert.equal(shouldCacheGet('/api/state'), false);
  assert.equal(shouldCacheGet('/api/auth/me'), false);
  assert.equal(shouldCacheGet('/api/backup'), false);
  assert.equal(ttlMsFor('/api/crm/lookups'), 5 * 60_000);
  assert.equal(ttlMsFor('/api/crm/leads'), 30_000);
  assert.equal(ttlMsFor('/api/crm/overview'), 60_000);
  assert.equal(ttlMsFor('/api/crm/analytics'), 120_000);
  assert.equal(cacheFamily('/api/crm/leads/abc/archive'), '/api/crm/leads');
  assert.equal(cacheFamily('/api/projects?limit=25'), '/api/projects');
  assert.equal(cacheFamily('/api/tech/overview'), '/api/tech/overview');
  assert.equal(cacheFamily('/api/tech/surveys/abc'), '/api/tech/surveys');
  assert.equal(cacheFamily('/api/tech/drawings?x=1'), '/api/tech/drawings');
  assert.equal(cacheFamily('/api/tech/requirements'), '/api/tech/requirements');
  assert.equal(cacheFamily('/api/tech/workspaces/111'), '/api/tech/workspaces');
  assert.equal(cacheFamily('/api/tech/boq/abc/lines'), '/api/tech/boq');
  assert.equal(cacheFamily('/api/tech/files/abc'), '/api/tech/files');
  assert.notEqual(cacheFamily('/api/tech/surveys'), cacheFamily('/api/tech/boq'));
  assert.notEqual(cacheFamily('/api/tech/overview'), '/api/tech');
  assert.equal(ttlMsFor('/api/tech/engineers'), 5 * 60_000);

  for (const moduleId of OWN_API_MODULES) {
    assert.equal(moduleNeedsErpState(moduleId), false, `${moduleId} must not require GET /api/state`);
  }
  assert.equal(moduleNeedsErpState('overview'), true);
  assert.equal(moduleNeedsErpState('hr'), true);
  assert.equal(moduleNeedsErpState('qc'), true);
  assert.equal(moduleNeedsErpState('reports'), true);

  let loads = 0;
  const first = await withQueryCache('k', async () => {
    loads += 1;
    return 'a';
  });
  const second = await withQueryCache('k', async () => {
    loads += 1;
    return 'b';
  });
  assert.equal(first, 'a');
  assert.equal(second, 'a');
  assert.equal(loads, 1);
  assert.equal(peekQueryCache<string>('k')?.value, 'a');

  const [p1, p2] = await Promise.all([
    withQueryCache('dedupe', async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      loads += 1;
      return 1;
    }),
    withQueryCache('dedupe', async () => {
      loads += 1;
      return 2;
    }),
  ]);
  assert.equal(p1, 1);
  assert.equal(p2, 1);
  assert.equal(loads, 2);

  setQueryCache('/api/crm/leads?q=x', { items: [1] });
  setQueryCache('/api/admin/users', [{ id: 'u1' }]);
  invalidateMutationFamily('/api/crm/leads/1');
  assert.equal(peekQueryCache('/api/crm/leads?q=x'), undefined);
  assert.ok(peekQueryCache('/api/admin/users'));

  setQueryCache('stale', 'old', Date.now() - 60_000);
  assert.equal(peekQueryCache<string>('stale')?.value, 'old');
  const stale = await withQueryCache('stale', async () => 'fresh', { ttlMs: 1_000 });
  assert.equal(stale, 'fresh');
  assert.equal(peekQueryCache<string>('stale')?.value, 'fresh');

  setQueryCacheIdentity('user-a');
  setQueryCache('/api/crm/leads', { items: ['a-secret'] });
  assert.equal(peekQueryCache<{ items: string[] }>('/api/crm/leads')?.value.items[0], 'a-secret');
  setQueryCacheIdentity('user-b');
  assert.equal(peekQueryCache('/api/crm/leads'), undefined);
  const isolated = await withQueryCache('/api/crm/leads', async () => ({ items: ['b-only'] }));
  assert.deepEqual(isolated, { items: ['b-only'] });
  setQueryCacheIdentity('user-a');
  assert.equal(peekQueryCache('/api/crm/leads'), undefined);

  invalidateQueryCache();
  assert.equal(peekQueryCache('k'), undefined);

  let late = 0;
  const slow = withQueryCache('/api/crm/leads?q=race', async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
    late += 1;
    return { items: ['stale'] };
  });
  invalidateMutationFamily('/api/crm/leads');
  const staleWrite = await slow;
  assert.deepEqual(staleWrite, { items: ['stale'] });
  assert.equal(peekQueryCache('/api/crm/leads?q=race'), undefined);
  const fresh = await withQueryCache('/api/crm/leads?q=race', async () => ({ items: ['fresh'] }));
  assert.deepEqual(fresh, { items: ['fresh'] });
  assert.equal(late, 1);

  let rejects = 0;
  await assert.rejects(
    () =>
      withQueryCache('/api/crm/units?q=fail', async () => {
        rejects += 1;
        throw new Error('prefetch failed');
      }),
    /prefetch failed/
  );
  const recovered = await withQueryCache('/api/crm/units?q=fail', async () => {
    rejects += 1;
    return { items: ['ok'] };
  });
  assert.deepEqual(recovered, { items: ['ok'] });
  assert.equal(rejects, 2);

  let skipLoads = 0;
  await withQueryCache('skip-ttl', async () => {
    skipLoads += 1;
    return 'first';
  });
  const [a, b] = await Promise.all([
    withQueryCache('skip-ttl', async () => {
      skipLoads += 1;
      await new Promise((resolve) => setTimeout(resolve, 20));
      return 'fresh-a';
    }, { skipTtl: true }),
    withQueryCache('skip-ttl', async () => {
      skipLoads += 1;
      return 'fresh-b';
    }, { skipTtl: true }),
  ]);
  assert.equal(a, 'fresh-a');
  assert.equal(b, 'fresh-a');
  assert.equal(skipLoads, 2, 'skipTtl must bypass TTL but still single-flight');

  console.log('query-cache tests passed');
}

void main();
