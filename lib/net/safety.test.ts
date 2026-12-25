import assert from 'node:assert/strict';
import {
  circuitSnapshotForTests,
  classifyHttpFailure,
  isAuthRecoveryPath,
  isCircuitOpen,
  recordRequestFailure,
  recordRequestSuccess,
  resetNetworkSafetyForTests,
  retryAfterHeaderMs,
  shouldSuppressAuthLoop,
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

  assert.equal(isAuthRecoveryPath('/api/auth/me'), true);
  assert.equal(isAuthRecoveryPath('/api/auth/login', 'POST'), true);
  recordRequestFailure('/api/auth/me', 'auth');
  assert.equal(isCircuitOpen('/api/auth/me'), false, 'session probe 401 must not open the auth circuit');
  assert.equal(shouldSuppressAuthLoop(), false, 'session probe 401 must not suppress login');
  recordRequestFailure('/api/auth/login', 'auth');
  assert.equal(shouldSuppressAuthLoop(), false, 'failed login must not rewrite as session expired');

  recordRequestFailure('/api/crm/overview', 'forbidden');
  assert.equal(isCircuitOpen('/api/crm/overview'), true);
  assert.equal(isCircuitOpen('/api/crm/overview?fresh=1'), true, 'circuit is per resource family');
  assert.equal(isCircuitOpen('/api/crm/customers'), false);
  recordRequestSuccess('/api/crm/overview');
  assert.equal(isCircuitOpen('/api/crm/overview'), false);

  recordRequestFailure('/api/crm/analytics', 'hostBlock');
  assert.ok(circuitSnapshotForTests().some((item) => item.key === '/api/crm/analytics'));

  assert.equal(retryAfterHeaderMs('5'), 5_000);
  const httpDate = new Date(Date.now() + 8_000).toUTCString();
  const fromDate = retryAfterHeaderMs(httpDate);
  assert.ok(fromDate !== undefined && fromDate >= 7_000 && fromDate <= 8_000);
  console.log('network safety tests passed');
}

void main();
