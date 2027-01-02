import assert from 'node:assert/strict';
import { filterChangeForUser, familiesFromPath, resourceIdFromPath, userMayReceiveFamily } from './families.ts';
import type { AuthUser } from '../auth/types.ts';
import { AUTH_REFRESH_MS } from './sse.ts';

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
  assert.ok(AUTH_REFRESH_MS >= 60_000, 'session probe must not run more than once per minute per connection');
  assert.ok(familiesFromPath('/api/crm/customers').includes('/api/crm/leads'));
  assert.ok(familiesFromPath('/api/crm/leads/1/stage').includes('/api/crm/follow-ups'));
  assert.ok(familiesFromPath('/api/crm/leads/1/follow-ups').includes('/api/crm/leads'));
  assert.equal(resourceIdFromPath('/api/projects/11111111-1111-4111-8111-111111111111'), '11111111-1111-4111-8111-111111111111');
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
  const withheld = filterChangeForUser(scoped, {
    families: ['/api/crm/customers'],
    revision: 'x',
    visibility: 'all',
  });
  assert.deepEqual(withheld.families, []);
  assert.equal(withheld.catchup, false, 'must not hint catch-up when eligibility cannot be proven');

  const eligibleId = '22222222-2222-4222-8222-222222222222';
  const ineligibleId = '33333333-3333-4333-8333-333333333333';
  const eligible = user({
    id: eligibleId,
    isRoot: false,
    effectivePermissions: ['customers.read'],
    scopes: [{ id: '1', scopeType: 'own_assigned', resourceId: null }],
  });
  const ineligible = user({
    id: ineligibleId,
    isRoot: false,
    effectivePermissions: ['customers.read'],
    scopes: [{ id: '1', scopeType: 'own_assigned', resourceId: null }],
  });
  const assignedChange = {
    families: ['/api/crm/customers'],
    revision: 'x',
    visibility: 'restricted' as const,
    assigneeUserId: eligibleId,
  };
  const assigned = filterChangeForUser(eligible, assignedChange);
  assert.ok(assigned.families.includes('/api/crm/customers'), 'eligible restricted employee must receive the event');
  const withheldOther = filterChangeForUser(ineligible, assignedChange);
  assert.deepEqual(withheldOther.families, [], 'ineligible restricted employee must not receive the event');
  assert.equal(withheldOther.catchup, false);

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
  const projectWithheld = filterChangeForUser(projectScoped, {
    families: ['/api/projects'],
    revision: 'y',
    visibility: 'all',
  });
  assert.deepEqual(projectWithheld.families, []);
  assert.equal(projectWithheld.catchup, false);
  const projectAllowed = filterChangeForUser(projectScoped, {
    families: ['/api/projects'],
    revision: 'y',
    visibility: 'all',
    projectId: 'p1',
  });
  assert.ok(projectAllowed.families.includes('/api/projects'));
  const finance = user({
    isRoot: false,
    effectivePermissions: ['advertising.read'],
    scopes: [{ id: '1', scopeType: 'all_resources', resourceId: null }],
  });
  assert.equal(userMayReceiveFamily(finance, '/api/crm/campaigns'), true);
  assert.equal(userMayReceiveFamily(finance, '/api/crm/customers'), false);

  assert.equal(familiesFromPath('/api/quotes/quotations')[0], '/api/quotes/quotations');
  assert.ok(familiesFromPath('/api/quotes/quotations').includes('/api/quotes/overview'));
  assert.equal(familiesFromPath('/api/tech/surveys')[0], '/api/tech/surveys');
  assert.ok(familiesFromPath('/api/tech/surveys').includes('/api/tech/overview'));
  assert.ok(!familiesFromPath('/api/tech/surveys').includes('/api/tech'));
  const techEng = user({
    isRoot: false,
    effectivePermissions: ['technical_office.read', 'technical_office.manage', 'contracts.read'],
    scopes: [{ id: '1', scopeType: 'selected_projects', resourceId: 'proj-1' }],
  });
  assert.equal(userMayReceiveFamily(techEng, '/api/tech/boq'), true);
  const techWithheld = filterChangeForUser(techEng, {
    families: ['/api/tech/boq'],
    revision: 'z',
    visibility: 'restricted',
  });
  assert.deepEqual(techWithheld.families, []);
  const techAllowed = filterChangeForUser(techEng, {
    families: ['/api/tech/boq'],
    revision: 'z',
    visibility: 'restricted',
    projectId: 'proj-1',
  });
  assert.ok(techAllowed.families.includes('/api/tech/boq'));
  const otherProj = filterChangeForUser(techEng, {
    families: ['/api/tech/surveys'],
    revision: 'z',
    visibility: 'restricted',
    projectId: 'proj-other',
  });
  assert.deepEqual(otherProj.families, []);
  const assignedEngineer = user({
    isRoot: false,
    effectivePermissions: ['technical_office.read'],
    scopes: [{ id: '1', scopeType: 'assigned_projects', resourceId: null }],
  });
  const assigneeAllowed = filterChangeForUser(assignedEngineer, {
    families: ['/api/tech/surveys'],
    revision: 'z',
    visibility: 'restricted',
    projectId: 'unknown-without-lookup',
    assigneeUserId: assignedEngineer.id,
  });
  assert.ok(assigneeAllowed.families.includes('/api/tech/surveys'));
  const assigneeOther = filterChangeForUser(assignedEngineer, {
    families: ['/api/tech/surveys'],
    revision: 'z',
    visibility: 'restricted',
    projectId: 'unknown-without-lookup',
    assigneeUserId: '99999999-9999-4999-8999-999999999999',
  });
  assert.deepEqual(assigneeOther.families, []);
  console.log('sync family authorization tests passed');
}

void main();
