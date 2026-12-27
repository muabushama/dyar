import type { AuthUser } from './types.js';
import { hasPermission, type ProjectAccess } from './authorize.js';
import { forbidden } from '../errors.js';

export type QuotesFinancialFlags = {
  costs: boolean;
  costsUpdate: boolean;
  profits: boolean;
  selling: boolean;
  sellingUpdate: boolean;
  balances: boolean;
  balancesUpdate: boolean;
};

export function quotesFinancialFlags(user: AuthUser): QuotesFinancialFlags {
  return {
    costs: hasPermission(user, 'finance.costs.read'),
    costsUpdate: hasPermission(user, 'finance.costs.update'),
    profits: hasPermission(user, 'finance.profits.read'),
    selling: hasPermission(user, 'finance.selling.read'),
    sellingUpdate: hasPermission(user, 'finance.selling.update'),
    balances: hasPermission(user, 'finance.balances.read'),
    balancesUpdate: hasPermission(user, 'finance.balances.update'),
  };
}

export function assertQuotesRead(user: AuthUser): void {
  const ok =
    hasPermission(user, 'quotations.read') ||
    hasPermission(user, 'pricing.read') ||
    hasPermission(user, 'contracts.read');
  if (!ok) throw forbidden('Forbidden');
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
