import assert from 'node:assert/strict';
import { expandFamilies, isRegisteredFamily, RESOURCE_FAMILIES } from './registry.ts';
import { syncAudienceFromUserId } from './broadcast.ts';
import {
  invalidateQueryCache,
  queryCacheGeneration,
  resetQueryCacheForTests,
  subscribeQueryCache,
} from '../query-cache.ts';

async function main() {
  const expanded = expandFamilies([RESOURCE_FAMILIES.customers]);
  assert.ok(expanded.includes(RESOURCE_FAMILIES.leads));
  assert.equal(isRegisteredFamily('/api/crm/customers'), true);
  assert.equal(isRegisteredFamily('/api/unknown-module'), false);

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
  console.log('sync tests passed');
}

void main();
