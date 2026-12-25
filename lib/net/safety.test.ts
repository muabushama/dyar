import assert from 'node:assert/strict';
import {
  circuitSnapshotForTests,
  classifyHttpFailure,
  isCircuitOpen,
  recordRequestFailure,
  recordRequestSuccess,
  resetNetworkSafetyForTests,
} from './safety.ts';

async function main() {
  resetNetworkSafetyForTests();
  assert.equal(classifyHttpFailure(401, 'application/json', '{"error":"expired"}'), 'auth');
  assert.equal(classifyHttpFailure(403, 'application/json', '{"error":"Forbidden","code":"FORBIDDEN"}'), 'forbidden');
  assert.equal(
    classifyHttpFailure(403, 'text/html', '<html>Access to this resource on the server is denied</html>'),
    'hostBlock'
  );
  assert.equal(classifyHttpFailure(429, 'application/json', '{}'), 'rateLimit');
  assert.equal(classifyHttpFailure(503, 'application/json', '{}'), 'server');

  recordRequestFailure('/api/crm/overview', 'forbidden');
  assert.equal(isCircuitOpen('/api/crm/overview'), true);
  assert.equal(isCircuitOpen('/api/crm/overview?fresh=1'), true, 'circuit is per resource family');
  assert.equal(isCircuitOpen('/api/crm/customers'), false);
  recordRequestSuccess('/api/crm/overview');
  assert.equal(isCircuitOpen('/api/crm/overview'), false);

  recordRequestFailure('/api/crm/analytics', 'hostBlock');
  assert.ok(circuitSnapshotForTests().some((item) => item.key === '/api/crm/analytics'));
  console.log('network safety tests passed');
}

void main();
