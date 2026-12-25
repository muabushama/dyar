import assert from 'node:assert/strict';
import { canReadTechnicalFinancials } from './tech-access.ts';
import type { AuthUser } from './types.ts';

function user(permissions: string[]): AuthUser {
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
    grants: permissions,
    denials: [],
    sessionId: 's',
    isRoot: false,
    effectivePermissions: permissions,
    scopes: [{ id: '1', scopeType: 'all_resources', resourceId: null }],
  };
}

async function main() {
  assert.equal(canReadTechnicalFinancials(user(['technical_office.manage', 'technical_office.read', 'contracts.read'])), false);
  assert.equal(canReadTechnicalFinancials(user(['drawings.approve', 'boq.approve'])), false);
  assert.equal(canReadTechnicalFinancials(user(['finance.costs.read'])), true);
  assert.equal(canReadTechnicalFinancials(user(['finance.profits.read'])), true);
  console.log('technical financial authorization tests passed');
}

void main();
