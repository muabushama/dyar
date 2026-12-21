import { query } from '../db.js';
import { forbidden, unauthorized } from '../errors.js';
import type { AuthUser, ResourceRef, ScopeType } from './types.js';

const PROJECT_SCOPE_TYPES: ScopeType[] = ['assigned_projects', 'selected_projects'];
const WAREHOUSE_SCOPE_TYPES: ScopeType[] = ['all_warehouses', 'selected_warehouses'];
const DEPARTMENT_SCOPE_TYPES: ScopeType[] = ['own_department', 'selected_departments'];

export function resolveEffectivePermissions(grants: string[], denials: string[]): string[] {
  const denied = new Set(denials);
  return [...new Set(grants)].filter((code) => !denied.has(code)).sort();
}

export function hasPermission(user: AuthUser | null | undefined, code: string): boolean {
  if (!user || !user.isActive) return false;
  return user.effectivePermissions.includes(code);
}

export function assertAuthenticated(user: AuthUser | null | undefined): AuthUser {
  if (!user) throw unauthorized('Authentication required');
  if (!user.isActive) throw forbidden('Account is deactivated');
  return user;
}

export function assertPermission(user: AuthUser | null | undefined, code: string): AuthUser {
  const current = assertAuthenticated(user);
  if (current.isRoot && code !== '') {
    // Root still uses assigned permissions, not an implicit bypass of missing codes.
  }
  if (!hasPermission(current, code)) {
    throw forbidden('Forbidden');
  }
  return current;
}

export function assertAnyPermission(user: AuthUser | null | undefined, codes: string[]): AuthUser {
  const current = assertAuthenticated(user);
  if (!codes.some((code) => hasPermission(current, code))) {
    throw forbidden('Forbidden');
  }
  return current;
}

function hasScope(user: AuthUser, types: ScopeType[]): boolean {
  return user.scopes.some((scope) => types.includes(scope.scopeType) || scope.scopeType === 'all_resources');
}

export function canAccessResource(user: AuthUser, resource: ResourceRef = {}): boolean {
  if (!user.isActive) return false;
  const hasAll = user.scopes.some((scope) => scope.scopeType === 'all_resources') || user.scopes.length === 0;
  if (hasAll && !user.scopes.some((scope) => PROJECT_SCOPE_TYPES.includes(scope.scopeType) || WAREHOUSE_SCOPE_TYPES.includes(scope.scopeType) || DEPARTMENT_SCOPE_TYPES.includes(scope.scopeType))) {
    return true;
  }

  if (resource.projectId) {
    const projectScopes = user.scopes.filter((scope) =>
      ['all_resources', 'assigned_projects', 'selected_projects'].includes(scope.scopeType)
    );
    if (projectScopes.length) {
      const allProjects = projectScopes.some((scope) => scope.scopeType === 'all_resources');
      const assigned =
        projectScopes.some((scope) => scope.scopeType === 'assigned_projects') &&
        (resource.assignedProjectIds || []).includes(resource.projectId);
      const selected = projectScopes.some(
        (scope) => scope.scopeType === 'selected_projects' && scope.resourceId === resource.projectId
      );
      if (!allProjects && !assigned && !selected) return false;
    }
  }

  if (resource.warehouseId) {
    const warehouseScopes = user.scopes.filter((scope) =>
      ['all_resources', 'all_warehouses', 'selected_warehouses'].includes(scope.scopeType)
    );
    if (warehouseScopes.length) {
      const allWh = warehouseScopes.some(
        (scope) => scope.scopeType === 'all_resources' || scope.scopeType === 'all_warehouses'
      );
      const selected = warehouseScopes.some(
        (scope) => scope.scopeType === 'selected_warehouses' && scope.resourceId === resource.warehouseId
      );
      if (!allWh && !selected) return false;
    }
  }

  if (resource.departmentId) {
    const deptScopes = user.scopes.filter((scope) =>
      ['all_resources', 'own_department', 'selected_departments'].includes(scope.scopeType)
    );
    if (deptScopes.length) {
      const allDept = deptScopes.some((scope) => scope.scopeType === 'all_resources');
      const own =
        deptScopes.some((scope) => scope.scopeType === 'own_department') &&
        user.departmentId === resource.departmentId;
      const selected = deptScopes.some(
        (scope) => scope.scopeType === 'selected_departments' && scope.resourceId === resource.departmentId
      );
      if (!allDept && !own && !selected) return false;
    }
  }

  void hasScope;
  return true;
}

export function assertResourceAccess(user: AuthUser, resource: ResourceRef = {}): void {
  if (!canAccessResource(user, resource)) {
    throw forbidden('Forbidden');
  }
}

export async function loadAssignedProjectIds(userId: string): Promise<string[]> {
  const result = await query<{ uid: string; id: string; code: string }>(
    `select coalesce(p.uid::text, p.id::text) as uid, p.id::text as id, p.code
     from public.project_members pm
     join public.projects p on p.id = pm.project_id
     where pm.user_id = $1`,
    [userId]
  ).catch(() => ({ rows: [] as Array<{ uid: string; id: string; code: string }> }));
  return [...new Set(result.rows.flatMap((row) => [row.uid, row.id, row.code]))];
}
