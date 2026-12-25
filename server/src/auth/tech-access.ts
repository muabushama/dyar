import type { AuthUser } from './types.js';
import { hasPermission, type ProjectAccess } from './authorize.js';
import { forbidden } from '../errors.js';

export const TECH_FINANCIAL_PERMISSIONS = ['finance.costs.read', 'finance.profits.read'] as const;

export function canReadTechnicalFinancials(user: AuthUser): boolean {
  if (!user.isActive) return false;
  return TECH_FINANCIAL_PERMISSIONS.some((code) => hasPermission(user, code));
}

export function assertTechnicalOfficeRead(user: AuthUser): void {
  if (!hasPermission(user, 'technical_office.read') && !hasPermission(user, 'technical_office.manage')) {
    throw forbidden('Forbidden');
  }
}

export function projectAccessSql(
  access: ProjectAccess,
  alias: string,
  paramIndex: number
): { sql: string; params: unknown[]; next: number } {
  if (access.kind === 'all') return { sql: 'true', params: [], next: paramIndex };
  if (access.kind === 'none') return { sql: 'false', params: [], next: paramIndex };
  return {
    sql: `(${alias}.uid::text = any($${paramIndex}::text[]) or ${alias}.id::text = any($${paramIndex}::text[]) or ${alias}.code = any($${paramIndex}::text[]))`,
    params: [access.ids],
    next: paramIndex + 1,
  };
}
