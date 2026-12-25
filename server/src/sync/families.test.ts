import assert from 'node:assert/strict';
import { filterChangeForUser, familiesFromPath, userMayReceiveFamily } from './families.ts';
import type { AuthUser } from '../auth/types.ts';

function user(partial: Partial<AuthUser> & Pick<AuthUser, 'effectivePermissions' | 'scopes' | 'isRoot'>): AuthUser {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    username: 'u',
    arName: 'u',
    enName: 'u',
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
    ...partial,
  };
}

async function main() {
  assert.ok(familiesFromPath('/api/crm/customers').includes('/api/crm/leads'));
  assert.ok(familiesFromPath('/api/approvals/1/decide').includes('/api/state'));
  const scoped = user({
    isRoot: false,
    effectivePermissions: ['customers.read'],
    scopes: [{ id: '1', scopeType: 'own_assigned', resourceId: null }],
  });
  const all = user({
    isRoot: true,
    effectivePermissions: ['customers.read'],
    scopes: [{ id: '1', scopeType: 'all_resources', resourceId: null }],
  });
  const leaked = filterChangeForUser(scoped, {
    families: ['/api/crm/customers'],
    revision: 'x',
    visibility: 'all',
  });
  assert.deepEqual(leaked.families, []);
  assert.equal(leaked.catchup, true);
  const allowed = filterChangeForUser(all, {
    families: ['/api/crm/customers'],
    revision: 'x',
    visibility: 'all',
  });
  assert.ok(allowed.families.includes('/api/crm/customers'));
  assert.equal(userMayReceiveFamily(scoped, '/api/mystery'), false);
  const projectScoped = user({
    isRoot: false,
    effectivePermissions: ['projects.read', 'customers.read'],
    scopes: [{ id: '1', scopeType: 'selected_projects', resourceId: 'p1' }],
  });
  const projectEvent = filterChangeForUser(projectScoped, {
    families: ['/api/projects'],
    revision: 'y',
    visibility: 'all',
  });
  assert.deepEqual(projectEvent.families, []);
  assert.equal(projectEvent.catchup, true);
  const finance = user({
    isRoot: false,
    effectivePermissions: ['advertising.read'],
    scopes: [{ id: '1', scopeType: 'all_resources', resourceId: null }],
  });
  assert.equal(userMayReceiveFamily(finance, '/api/crm/campaigns'), true);
  assert.equal(userMayReceiveFamily(finance, '/api/crm/customers'), false);
  console.log('sync family authorization tests passed');
}

void main();
