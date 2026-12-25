import type { AuthUser } from '../auth/types.js';
import { resolveCrmAccess } from '../auth/crm-access.js';

export type SyncChange = {
  families: string[];
  revision: string;
  visibility: 'all' | 'restricted';
  assigneeUserId?: string | null;
};

export function cacheFamily(path: string): string {
  const segs = path.split('?')[0].split('/').filter(Boolean);
  if (segs[0] === 'api' && segs[1] === 'crm' && segs[2]) return `/api/crm/${segs[2]}`;
  if (segs[0] === 'api' && segs[1]) return `/api/${segs[1]}`;
  return path.split('?')[0];
}

export function familiesFromPath(path: string): string[] {
  const family = cacheFamily(path);
  const extra: string[] = [family];
  if (path.startsWith('/api/crm')) {
    extra.push('/api/crm/overview', '/api/crm/analytics');
    if (path.includes('/customers')) extra.push('/api/crm/units', '/api/crm/leads', '/api/crm/follow-ups');
    if (path.includes('/leads') || path.includes('/follow-ups') || path.includes('/units') || path.includes('/interactions')) {
      extra.push('/api/crm/customers');
    }
  }
  if (path.startsWith('/api/projects')) extra.push('/api/crm/leads', '/api/crm/overview', '/api/state');
  if (path.startsWith('/api/admin')) extra.push('/api/auth');
  if (path.startsWith('/api/auth')) extra.push('/api/auth');
  if (path === '/api/state' || path.startsWith('/api/erp') || path.startsWith('/api/qc') || path.startsWith('/api/hr')) {
    extra.push('/api/state');
  }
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
  '/api/auth': 'users.read',
};

export function permissionForFamily(family: string): string | null {
  return READ_PERMISSION[family] || null;
}

export function userMayReceiveFamily(user: AuthUser, family: string): boolean {
  if (family === '/api/auth') return true;
  const permission = permissionForFamily(family);
  if (permission && !user.isRoot && !user.effectivePermissions.includes(permission)) return false;
  if (family.startsWith('/api/crm')) {
    const access = resolveCrmAccess(user);
    if (access.kind === 'none') return false;
  }
  return true;
}

export function filterChangeForUser(user: AuthUser, change: SyncChange): string[] {
  const access = resolveCrmAccess(user);
  return change.families.filter((family) => {
    if (!userMayReceiveFamily(user, family)) return false;
    if (!family.startsWith('/api/crm')) return true;
    if (access.kind === 'all') return true;
    if (change.visibility === 'restricted' && change.assigneeUserId) {
      return access.kind === 'filter' && access.assignedUserIds.includes(change.assigneeUserId);
    }
    // Unknown or unrestricted payload would reveal other records to scoped users.
    return false;
  });
}
