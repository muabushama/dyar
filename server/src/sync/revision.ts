import type { AuthUser } from '../auth/types.js';
import { userMayReceiveFamily } from './families.js';

/**
 * Audit timestamps plus IDs are not a complete concurrent-commit cursor.
 * This endpoint only advertises that catch-up must revalidate currently visible
 * authorized families. It does not scan audit_events as a guaranteed log.
 */
export function revisionPayload(user: AuthUser) {
  const visibleFamilies = [
    '/api/crm/customers',
    '/api/crm/leads',
    '/api/crm/units',
    '/api/crm/follow-ups',
    '/api/crm/campaigns',
    '/api/crm/overview',
    '/api/projects',
    '/api/admin',
    '/api/state',
  ].filter((family) => userMayReceiveFamily(user, family));
  return {
    conservative: true as const,
    families: [] as string[],
    visibleFamilies,
    serverTime: new Date().toISOString(),
  };
}
