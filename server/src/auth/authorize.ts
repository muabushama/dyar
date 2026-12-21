import { query } from '../db.js';
import { forbidden, unauthorized } from '../errors.js';
import type { AuthUser, ResourceRef, ScopeType } from './types.js';

export type ProjectAccess =
  | { kind: 'all' }
  | { kind: 'none' }
  | { kind: 'ids'; ids: string[] };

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

export function hasAllResources(user: AuthUser): boolean {
  return user.scopes.some((scope) => scope.scopeType === 'all_resources');
}

export function selectedIds(user: AuthUser, type: ScopeType): string[] {
  return user.scopes
    .filter((scope) => scope.scopeType === type && scope.resourceId)
    .map((scope) => String(scope.resourceId));
}

export function canAccessResource(user: AuthUser, resource: ResourceRef = {}): boolean {
  if (!user.isActive) return false;
  if (hasAllResources(user)) return true;

  const asksProject = Boolean(resource.projectId);
  const asksWarehouse = Boolean(resource.warehouseId);
  const asksDepartment = Boolean(resource.departmentId);
  if (!asksProject && !asksWarehouse && !asksDepartment) {
    return true;
  }

  if (asksProject) {
    const assigned = resource.assignedProjectIds || [];
    const selected = selectedIds(user, 'selected_projects');
    const usesAssigned = user.scopes.some((scope) => scope.scopeType === 'assigned_projects');
    const usesSelected = user.scopes.some((scope) => scope.scopeType === 'selected_projects');
    if (!usesAssigned && !usesSelected) return false;
    const allowed = new Set<string>([
      ...(usesAssigned ? assigned : []),
      ...(usesSelected ? selected : []),
    ]);
    if (!resource.projectId || !allowed.has(resource.projectId)) return false;
  }

  if (asksWarehouse) {
    if (user.scopes.some((scope) => scope.scopeType === 'all_warehouses')) {
      // allowed for this dimension
    } else {
      const selected = selectedIds(user, 'selected_warehouses');
      if (!resource.warehouseId || !selected.includes(resource.warehouseId)) return false;
    }
  }

  if (asksDepartment) {
    const own =
      user.scopes.some((scope) => scope.scopeType === 'own_department') &&
      Boolean(user.departmentId) &&
      user.departmentId === resource.departmentId;
    const selected = selectedIds(user, 'selected_departments');
    if (!own && (!resource.departmentId || !selected.includes(resource.departmentId))) return false;
  }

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
  );
  return [...new Set(result.rows.flatMap((row) => [row.uid, row.id, row.code]))];
}

export async function resolveProjectAccess(user: AuthUser): Promise<ProjectAccess> {
  if (hasAllResources(user)) return { kind: 'all' };
  const usesAssigned = user.scopes.some((scope) => scope.scopeType === 'assigned_projects');
  const usesSelected = user.scopes.some((scope) => scope.scopeType === 'selected_projects');
  if (!usesAssigned && !usesSelected) return { kind: 'none' };
  const ids = [
    ...(usesAssigned ? await loadAssignedProjectIds(user.id) : []),
    ...(usesSelected ? selectedIds(user, 'selected_projects') : []),
  ];
  const unique = [...new Set(ids.filter(Boolean))];
  return unique.length ? { kind: 'ids', ids: unique } : { kind: 'none' };
}

export async function resolveWarehouseAccess(user: AuthUser): Promise<ProjectAccess> {
  if (hasAllResources(user) || user.scopes.some((scope) => scope.scopeType === 'all_warehouses')) {
    return { kind: 'all' };
  }
  const ids = selectedIds(user, 'selected_warehouses');
  return ids.length ? { kind: 'ids', ids } : { kind: 'none' };
}

export function actorScopeIds(user: AuthUser): {
  allResources: boolean;
  projects: string[];
  warehouses: string[];
  departments: string[];
  assignedProjects: boolean;
} {
  return {
    allResources: hasAllResources(user),
    projects: selectedIds(user, 'selected_projects'),
    warehouses: selectedIds(user, 'selected_warehouses'),
    departments: [
      ...selectedIds(user, 'selected_departments'),
      ...(user.departmentId && user.scopes.some((scope) => scope.scopeType === 'own_department')
        ? [user.departmentId]
        : []),
    ],
    assignedProjects: user.scopes.some((scope) => scope.scopeType === 'assigned_projects'),
  };
}
