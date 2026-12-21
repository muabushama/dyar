import { query } from '../db.js';
import { badRequest, forbidden, notFound } from '../errors.js';
import {
  actorScopeIds,
  hasAllResources,
  hasPermission,
  loadAssignedProjectIds,
} from './authorize.js';
import { countActiveRoots } from './session.js';
import type { AuthUser, ScopeType } from './types.js';

export function canDelegatePermission(actor: AuthUser, code: string): boolean {
  return actor.isRoot || hasPermission(actor, code);
}

export async function assertDelegableRoles(actor: AuthUser, roleIds: string[]): Promise<void> {
  if (!roleIds.length) return;
  const roles = await query<{ id: string; code: string }>(
    `select id, code from public.roles where id = any($1::uuid[])`,
    [roleIds]
  );
  if (roles.rowCount !== roleIds.length) throw badRequest('Unknown role');
  if (!actor.isRoot && roles.rows.some((role) => role.code === 'system_root')) {
    throw forbidden('Cannot assign the protected root role');
  }
  const perms = await query<{ code: string }>(
    `select distinct p.code
     from public.role_permissions rp
     join public.permissions p on p.id = rp.permission_id
     where rp.role_id = any($1::uuid[])`,
    [roleIds]
  );
  const extra = perms.rows.map((row) => row.code).filter((code) => !canDelegatePermission(actor, code));
  if (extra.length) throw forbidden('Cannot assign a role containing permissions you cannot delegate');
}

export async function assertNotProtectedRoot(actor: AuthUser, userId: string, action: string): Promise<void> {
  const target = await query<{ is_root: boolean; is_synthetic: boolean; is_active: boolean }>(
    `select is_root, is_synthetic, is_active from public.users where id = $1`,
    [userId]
  );
  if (!target.rows[0]) throw notFound('User', userId);
  if (target.rows[0].is_root && !target.rows[0].is_synthetic && !actor.isRoot) {
    throw forbidden(`Cannot ${action} the protected root administrator`);
  }
}

export async function assertNotLastRootLockout(userId: string): Promise<void> {
  const target = await query<{ is_root: boolean; is_synthetic: boolean; is_active: boolean }>(
    `select is_root, is_synthetic, is_active from public.users where id = $1`,
    [userId]
  );
  if (!target.rows[0]) throw notFound('User', userId);
  if (target.rows[0].is_root && target.rows[0].is_active && !target.rows[0].is_synthetic) {
    if ((await countActiveRoots()) <= 1) {
      throw badRequest('Cannot lock out the last active root administrator');
    }
  }
}

export function assertNotSelfEscalation(actor: AuthUser, userId: string): void {
  if (actor.id === userId && !actor.isRoot) {
    throw forbidden('Cannot increase your own privileges');
  }
}

export async function assertDelegableScopes(
  actor: AuthUser,
  scopes: Array<{ scopeType: ScopeType; resourceId?: string | null }>
): Promise<void> {
  const actorScopes = actorScopeIds(actor);
  const assigned = actorScopes.assignedProjects ? await loadAssignedProjectIds(actor.id) : [];
  for (const scope of scopes) {
    if (scope.scopeType === 'all_resources' && !actorScopes.allResources && !actor.isRoot) {
      throw forbidden('Cannot grant unrestricted resource access');
    }
    if (scope.scopeType === 'all_warehouses' && !actorScopes.allResources && !actor.isRoot) {
      const hasAllWh = actor.scopes.some((item) => item.scopeType === 'all_warehouses');
      if (!hasAllWh) throw forbidden('Cannot grant warehouse access beyond your authority');
    }
    if (scope.scopeType === 'selected_projects' && scope.resourceId) {
      const allowed = actorScopes.allResources || actor.isRoot || actorScopes.projects.includes(scope.resourceId) || assigned.includes(scope.resourceId);
      if (!allowed) throw forbidden('Cannot grant project access beyond your authority');
    }
    if (scope.scopeType === 'selected_warehouses' && scope.resourceId) {
      if (!actorScopes.allResources && !actor.isRoot && !actorScopes.warehouses.includes(scope.resourceId)) {
        const hasAllWh = actor.scopes.some((item) => item.scopeType === 'all_warehouses');
        if (!hasAllWh) throw forbidden('Cannot grant warehouse access beyond your authority');
      }
    }
    if (scope.scopeType === 'selected_departments' && scope.resourceId) {
      if (!actorScopes.allResources && !actor.isRoot && !actorScopes.departments.includes(scope.resourceId)) {
        throw forbidden('Cannot grant department access beyond your authority');
      }
    }
  }
}

export function assertDelegableCodes(actor: AuthUser, codes: string[]): void {
  const extra = codes.filter((code) => !canDelegatePermission(actor, code));
  if (extra.length) throw forbidden('Cannot grant a permission you do not hold');
}

export function assertCanRemoveOverride(actor: AuthUser, permissionCode: string, previous: 'grant' | 'deny' | null): void {
  if (previous === 'deny' && !canDelegatePermission(actor, permissionCode)) {
    throw forbidden('Cannot remove a denial for a permission you cannot delegate');
  }
}

export function requireUnrestrictedResources(user: AuthUser): void {
  if (!hasAllResources(user) && !user.isRoot) {
    throw forbidden('Forbidden');
  }
}
