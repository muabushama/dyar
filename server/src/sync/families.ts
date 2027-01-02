import type { AuthUser } from '../auth/types.js';
import { hasAllResources, selectedIds } from '../auth/authorize.js';
import { resolveCrmAccess } from '../auth/crm-access.js';

export type SyncChange = {
  families: string[];
  revision: string;
  visibility: 'all' | 'restricted';
  assigneeUserId?: string | null;
  resourceId?: string | null;
  projectId?: string | null;
};

export type FilteredSync = { families: string[]; catchup: boolean };

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i;

export function cacheFamily(path: string): string {
  const segs = path.split('?')[0].split('/').filter(Boolean);
  if (segs[0] === 'api' && segs[1] === 'crm' && segs[2]) return `/api/crm/${segs[2]}`;
  if (segs[0] === 'api' && segs[1] === 'tech' && segs[2]) return `/api/tech/${segs[2]}`;
  if (segs[0] === 'api' && segs[1] === 'quotes' && segs[2]) return `/api/quotes/${segs[2]}`;
  if (segs[0] === 'api' && segs[1]) return `/api/${segs[1]}`;
  return path.split('?')[0];
}

export function resourceIdFromPath(path: string): string | null {
  const match = path.split('?')[0].match(UUID_RE);
  return match ? match[0] : null;
}

export function familiesFromPath(path: string): string[] {
  const family = cacheFamily(path);
  const extra: string[] = [family];
  if (path.startsWith('/api/crm')) {
    extra.push('/api/crm/overview', '/api/crm/analytics');
    if (path.includes('/customers')) extra.push('/api/crm/units', '/api/crm/leads', '/api/crm/follow-ups');
    if (path.includes('/leads') || path.includes('/follow-ups') || path.includes('/units') || path.includes('/interactions')) {
      extra.push('/api/crm/customers', '/api/crm/follow-ups', '/api/crm/leads');
    }
  }
  if (path.startsWith('/api/tech/')) {
    extra.push('/api/tech/overview');
    if (!path.startsWith('/api/tech/workspaces')) extra.push('/api/tech/workspaces');
  }
  if (path.startsWith('/api/quotes/')) {
    extra.push('/api/quotes/overview');
  }
  if (path.startsWith('/api/projects')) extra.push('/api/crm/leads', '/api/crm/overview', '/api/state');
  if (path.startsWith('/api/admin')) extra.push('/api/auth');
  if (path.startsWith('/api/auth')) extra.push('/api/auth');
  if (
    path === '/api/state' ||
    path.startsWith('/api/approvals') ||
    path.startsWith('/api/irs') ||
    path.startsWith('/api/notifications') ||
    path.startsWith('/api/backup') ||
    path.startsWith('/api/staff') ||
    path.startsWith('/api/tasks')
  ) {
    extra.push('/api/state');
  }
  if (path.startsWith('/api/leads') && !path.startsWith('/api/crm')) extra.push('/api/crm/leads', '/api/state');
  return [...new Set(extra)];
}

const READ_PERMISSION: Record<string, string> = {
  '/api/crm/customers': 'customers.read',
  '/api/crm/leads': 'leads.read',
  '/api/crm/units': 'customers.read',
  '/api/crm/follow-ups': 'leads.follow_up',
  '/api/crm/campaigns': 'advertising.read',
  '/api/crm/overview': 'customers.read',
  '/api/crm/analytics': 'crm.analytics.read',
  '/api/projects': 'projects.read',
  '/api/admin': 'users.read',
  '/api/tech/overview': 'technical_office.read',
  '/api/tech/workspaces': 'technical_office.read',
  '/api/tech/surveys': 'technical_office.read',
  '/api/tech/drawings': 'technical_office.read',
  '/api/tech/requirements': 'technical_office.read',
  '/api/tech/boq': 'technical_office.read',
  '/api/tech/engineers': 'technical_office.read',
  '/api/tech/products': 'technical_office.read',
  '/api/tech/uom': 'technical_office.read',
  '/api/tech/files': 'files.read',
  '/api/quotes/overview': 'quotations.read',
  '/api/quotes/requests': 'pricing.read',
  '/api/quotes/pricing': 'pricing.read',
  '/api/quotes/quotations': 'quotations.read',
  '/api/quotes/contracts': 'contracts.read',
  '/api/quotes/addenda': 'contracts.read',
};

export function permissionForFamily(family: string): string | null {
  return READ_PERMISSION[family] || null;
}

export function userMayReceiveFamily(user: AuthUser, family: string): boolean {
  if (family === '/api/auth') return Boolean(user.isRoot || user.effectivePermissions.includes('users.read'));
  if (family === '/api/state') return Boolean(user.isRoot || user.effectivePermissions.includes('projects.read'));
  const permission = permissionForFamily(family);
  if (!permission) return false;
  if (!user.isRoot && !user.effectivePermissions.includes(permission)) return false;
  if (family.startsWith('/api/crm')) {
    const access = resolveCrmAccess(user);
    if (access.kind === 'none') return false;
  }
  if (family === '/api/projects' && !hasAllResources(user) && !user.effectivePermissions.includes('projects.read') && !user.isRoot) {
    return false;
  }
  return true;
}

/**
 * Family permission is not enough. Resource-scoped users only receive an event
 * when this process can prove the mutated resource is in their scope without a
 * follow-up lookup. Otherwise the event is withheld (no catch-up hint).
 */
export function resourceScopeAllows(user: AuthUser, family: string, change: SyncChange): boolean {
  if (hasAllResources(user) || user.isRoot) return true;
  if (family === '/api/admin' || family === '/api/auth') return true;
  if (family.startsWith('/api/crm')) {
    const access = resolveCrmAccess(user);
    if (access.kind === 'all') return true;
    if (access.kind === 'none') return false;
    if (change.assigneeUserId && access.assignedUserIds.includes(change.assigneeUserId)) return true;
    return false;
  }
  if (family.startsWith('/api/tech/') || family.startsWith('/api/quotes/')) {
    if (change.assigneeUserId && change.assigneeUserId === user.id) return true;
    const projectId = change.projectId;
    const selected = selectedIds(user, 'selected_projects');
    const usesSelected = user.scopes.some((scope) => scope.scopeType === 'selected_projects');
    if (usesSelected && projectId && selected.includes(projectId)) return true;
    return false;
  }
  if (family === '/api/projects' || family === '/api/state') {
    const projectId = change.projectId || (family === '/api/projects' ? change.resourceId : null);
    const selected = selectedIds(user, 'selected_projects');
    const usesSelected = user.scopes.some((scope) => scope.scopeType === 'selected_projects');
    if (usesSelected && projectId && selected.includes(projectId)) return true;
    return false;
  }
  return false;
}

export function filterChangeForUser(user: AuthUser, change: SyncChange): FilteredSync {
  const families: string[] = [];
  for (const family of change.families) {
    if (!userMayReceiveFamily(user, family)) continue;
    if (!resourceScopeAllows(user, family, change)) continue;
    families.push(family);
  }
  return { families, catchup: false };
}
