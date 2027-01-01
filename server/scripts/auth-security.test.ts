import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import { redact } from '../src/auth/audit.js';
import { canAccessResource, resolveEffectivePermissions } from '../src/auth/authorize.js';
import { resolveCrmAccess } from '../src/auth/crm-access.js';
import { looksLikeDemoPassword } from '../src/auth/password.js';
import { requireCsrf } from '../src/middleware/csrf.js';
import type { AuthUser } from '../src/auth/types.js';
import { redactProjectFinancials } from '../src/services/erp.js';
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

function sampleUser(scopes: AuthUser['scopes']): AuthUser {
  return {
    id: '00000000-0000-0000-0000-000000000001',
    username: 'scoped',
    arName: 'م',
    enName: 's',
    email: null,
    phone: '',
    departmentId: null,
    isActive: true,
    isRoot: false,
    loginEnabled: true,
    mustResetPassword: false,
    lastLoginAt: null,
    roles: [],
    grants: ['projects.read'],
    denials: [],
    effectivePermissions: ['projects.read'],
    scopes,
    sessionId: 's',
  };
}

function testEmptyScopesDenyResourceAccess() {
  const empty = sampleUser([]);
  assert.equal(canAccessResource(empty, { projectId: 'p1' }), false);
  assert.equal(canAccessResource(empty, { warehouseId: 'w1' }), false);
  const all = sampleUser([{ id: '1', scopeType: 'all_resources', resourceId: null }]);
  assert.equal(canAccessResource(all, { projectId: 'p1' }), true);
  const selected = sampleUser([{ id: '1', scopeType: 'selected_projects', resourceId: 'p1' }]);
  assert.equal(canAccessResource(selected, { projectId: 'p1' }), true);
  assert.equal(canAccessResource(selected, { projectId: 'p2' }), false);
}

function testEmptyCrmScopesDeny() {
  const empty = sampleUser([]);
  assert.equal(resolveCrmAccess(empty).kind, 'none');
  const all = sampleUser([{ id: '1', scopeType: 'all_resources', resourceId: null }]);
  assert.equal(resolveCrmAccess(all).kind, 'all');
  const own = sampleUser([{ id: '1', scopeType: 'own_assigned', resourceId: null }]);
  const ownAccess = resolveCrmAccess(own);
  assert.equal(ownAccess.kind, 'filter');
  if (ownAccess.kind === 'filter') {
    assert.deepEqual(ownAccess.assignedUserIds, [own.id]);
  }
}

function testProjectFinancialRedaction() {
  const row = { contract: '100.00', cost: '40.00', profit: '60.00' };
  const none = sampleUser([]);
  const hidden = redactProjectFinancials(row, none);
  assert.equal(hidden.contract, null);
  assert.equal(hidden.cost, null);
  assert.equal(hidden.profit, null);
  const costsOnly = {
    ...sampleUser([{ id: '1', scopeType: 'all_resources', resourceId: null }]),
    effectivePermissions: ['projects.read', 'finance.costs.read'],
  };
  const costs = redactProjectFinancials(row, costsOnly);
  assert.equal(costs.contract, null);
  assert.equal(costs.cost, '40.00');
  assert.equal(costs.profit, null);
  const sellingOnly = {
    ...sampleUser([{ id: '1', scopeType: 'all_resources', resourceId: null }]),
    effectivePermissions: ['projects.read', 'finance.selling.read'],
  };
  const selling = redactProjectFinancials(row, sellingOnly);
  assert.equal(selling.contract, '100.00');
  assert.equal(selling.cost, null);
  assert.equal(selling.profit, null);
}

function invokeCsrf(headers: Record<string, string>, method = 'POST'): unknown {
  let captured: unknown = undefined;
  const req = {
    method,
    header(name: string) {
      return headers[name.toLowerCase()] || headers[name] || '';
    },
  } as unknown as Request;
  requireCsrf(req, {} as Response, (error?: unknown) => {
    captured = error;
  });
  return captured;
}

function testCsrfCookieMutations() {
  assert.equal(invokeCsrf({ authorization: 'Bearer token' }), undefined);
  const blocked = invokeCsrf({ origin: 'http://evil.example' });
  assert.equal(Boolean(blocked), true);
  assert.match(String((blocked as Error).message), /csrf/i);
}

testResolver();
testDemoPasswordBlocked();
testRedaction();
testMoneyPrecision();
testProjectRefStrict();
testEmptyScopesDenyResourceAccess();
testEmptyCrmScopesDeny();
testProjectFinancialRedaction();
testCsrfCookieMutations();
console.log(
  JSON.stringify({
    ok: true,
    tests: [
      'resolver',
      'demo-password',
      'redaction',
      'money-precision',
      'project-ref-strict',
      'empty-scopes-deny',
      'empty-crm-scopes-deny',
      'project-financial-redaction',
      'csrf-cookie-mutations',
    ],
  })
);
