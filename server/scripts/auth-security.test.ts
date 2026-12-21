import assert from 'node:assert/strict';
import { redact } from '../src/auth/audit.js';
import { resolveEffectivePermissions } from '../src/auth/authorize.js';
import { looksLikeDemoPassword } from '../src/auth/password.js';
import { moneyAdd, moneyFromInput, moneyMul, moneySub } from '../src/money.js';
import { AUTHORIZED_PROJECT_REF, RETIRED_PROJECT_REF, describeDatabaseUrl } from '../src/project.js';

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

function testMoneyPrecision() {
  assert.equal(moneyFromInput('123456789.12'), '123456789.12');
  assert.equal(moneyAdd('0.1', '0.2'), '0.3');
  assert.equal(moneySub('10.00', '0.01'), '9.99');
  assert.equal(moneyMul('100.50', '2'), '201');
  assert.equal(moneyMul('185.75', '28500'), '5293875');
}

function testProjectRefStrict() {
  const authorized = describeDatabaseUrl(
    `postgresql://postgres.${AUTHORIZED_PROJECT_REF}:x@aws-1-eu-west-1.pooler.supabase.com:5432/postgres`
  );
  assert.equal(authorized.isAuthorized, true);
  assert.equal(authorized.isRetired, false);
  const retired = describeDatabaseUrl(
    `postgresql://postgres.${RETIRED_PROJECT_REF}:x@aws-1-eu-west-1.pooler.supabase.com:5432/postgres`
  );
  assert.equal(retired.isAuthorized, false);
  assert.equal(retired.isRetired, true);
  const substringTrap = describeDatabaseUrl(
    `postgresql://postgres.jhifebtucmakeugwophuxx:x@aws-1-eu-west-1.pooler.supabase.com:5432/postgres`
  );
  assert.equal(substringTrap.isAuthorized, false);
  const hostTrap = describeDatabaseUrl(
    `postgresql://postgres:x@evil-${AUTHORIZED_PROJECT_REF}.example.com:5432/postgres`
  );
  assert.equal(hostTrap.isAuthorized, false);
}

testResolver();
testDemoPasswordBlocked();
testRedaction();
testMoneyPrecision();
testProjectRefStrict();
console.log(
  JSON.stringify({
    ok: true,
    tests: ['resolver', 'demo-password', 'redaction', 'money-precision', 'project-ref-strict'],
  })
);
