import type pg from 'pg';
import { forbidden } from '../errors.js';
import { hasAllResources, selectedIds } from './authorize.js';
import type { AuthUser } from './types.js';

export type CrmAccess =
  | { kind: 'all' }
  | { kind: 'none' }
  | { kind: 'filter'; assignedUserIds: string[]; departmentIds: string[] };

export function resolveCrmAccess(user: AuthUser): CrmAccess {
  if (hasAllResources(user)) return { kind: 'all' };
  const ownAssigned = user.scopes.some((scope) => scope.scopeType === 'own_assigned');
  const usesDepartment = user.scopes.some(
    (scope) => scope.scopeType === 'own_department' || scope.scopeType === 'selected_departments'
  );
  const departmentIds = [
    ...selectedIds(user, 'selected_departments'),
    ...(user.departmentId && user.scopes.some((scope) => scope.scopeType === 'own_department')
      ? [user.departmentId]
      : []),
  ].filter(Boolean);
  if (!ownAssigned && !usesDepartment) return { kind: 'none' };
  if (usesDepartment && !departmentIds.length && !ownAssigned) return { kind: 'none' };
  return {
    kind: 'filter',
    assignedUserIds: ownAssigned ? [user.id] : [],
    departmentIds: usesDepartment ? departmentIds : [],
  };
}

export function crmAccessSql(
  access: CrmAccess,
  assignedExpr: string,
  start = 1
): { sql: string; params: unknown[]; next: number } {
  if (access.kind === 'all') return { sql: 'true', params: [], next: start };
  if (access.kind === 'none') return { sql: 'false', params: [], next: start };
  const parts: string[] = [];
  const params: unknown[] = [];
  let index = start;
  if (access.assignedUserIds.length) {
    parts.push(`${assignedExpr} = $${index}::uuid`);
    params.push(access.assignedUserIds[0]);
    index += 1;
  }
  if (access.departmentIds.length) {
    parts.push(
      `exists (select 1 from public.users crm_au where crm_au.id = ${assignedExpr} and crm_au.department_id = any($${index}::uuid[]))`
    );
    params.push(access.departmentIds);
    index += 1;
  }
  if (!parts.length) return { sql: 'false', params: [], next: start };
  return { sql: `(${parts.join(' or ')})`, params, next: index };
}

export function assertCrmAccess(user: AuthUser, assignedUserId: string | null | undefined): void {
  const access = resolveCrmAccess(user);
  if (access.kind === 'all') return;
  if (access.kind === 'none') throw forbidden('Forbidden');
  if (assignedUserId && access.assignedUserIds.includes(assignedUserId)) return;
  // Department-only visibility needs a user-row lookup — fail closed here.
  throw forbidden('Forbidden');
}

export async function assertAssignedVisible(
  client: pg.PoolClient,
  user: AuthUser,
  assignedUserId: string | null | undefined
): Promise<void> {
  const access = resolveCrmAccess(user);
  if (access.kind === 'all') return;
  if (access.kind === 'none') throw forbidden('Forbidden');
  if (assignedUserId && access.assignedUserIds.includes(assignedUserId)) return;
  if (assignedUserId && access.departmentIds.length) {
    const row = await client.query<{ department_id: string | null }>(
      'select department_id from public.users where id = $1',
      [assignedUserId]
    );
    const departmentId = row.rows[0]?.department_id;
    if (departmentId && access.departmentIds.includes(departmentId)) return;
  }
  throw forbidden('Forbidden');
}
