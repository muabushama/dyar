import assert from 'node:assert/strict';
import { redact } from '../src/auth/audit.js';
import { resolveEffectivePermissions } from '../src/auth/authorize.js';
import { looksLikeDemoPassword } from '../src/auth/password.js';

function testResolver() {
  const effective = resolveEffectivePermissions(
    ['customers.read', 'finance.profits.read', 'customers.read'],
    ['finance.profits.read']
  );
  assert.deepEqual(effective, ['customers.read']);
  assert.equal(effective.includes('finance.profits.read'), false);
}

function testDemoPasswordBlocked() {
  assert.equal(looksLikeDemoPassword('Dyar@2026'), true);
  assert.equal(looksLikeDemoPassword('other'), false);
}

function testRedaction() {
  const out = redact({ password: 'secret', token: 'abc', username: 'admin' }) as Record<string, string>;
  assert.equal(out.password, '[redacted]');
  assert.equal(out.token, '[redacted]');
  assert.equal(out.username, 'admin');
}

testResolver();
testDemoPasswordBlocked();
testRedaction();
console.log(JSON.stringify({ ok: true, tests: ['resolver', 'demo-password', 'redaction'] }));
