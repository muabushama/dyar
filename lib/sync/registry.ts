/** Authoritative mutation family → dependent cache families. Only existing API relationships. */

export const RESOURCE_FAMILIES = {
  customers: '/api/crm/customers',
  leads: '/api/crm/leads',
  units: '/api/crm/units',
  followUps: '/api/crm/follow-ups',
  campaigns: '/api/crm/campaigns',
  overview: '/api/crm/overview',
  analytics: '/api/crm/analytics',
  projects: '/api/projects',
  auth: '/api/auth',
  admin: '/api/admin',
  state: '/api/state',
} as const;

const DEPENDENTS: Record<string, string[]> = {
  [RESOURCE_FAMILIES.customers]: [
    RESOURCE_FAMILIES.customers,
    RESOURCE_FAMILIES.units,
    RESOURCE_FAMILIES.leads,
    RESOURCE_FAMILIES.followUps,
    RESOURCE_FAMILIES.overview,
    RESOURCE_FAMILIES.analytics,
  ],
  [RESOURCE_FAMILIES.leads]: [
    RESOURCE_FAMILIES.leads,
    RESOURCE_FAMILIES.customers,
    RESOURCE_FAMILIES.units,
    RESOURCE_FAMILIES.followUps,
    RESOURCE_FAMILIES.overview,
    RESOURCE_FAMILIES.analytics,
    RESOURCE_FAMILIES.projects,
  ],
  [RESOURCE_FAMILIES.units]: [
    RESOURCE_FAMILIES.units,
    RESOURCE_FAMILIES.customers,
    RESOURCE_FAMILIES.leads,
    RESOURCE_FAMILIES.overview,
  ],
  [RESOURCE_FAMILIES.followUps]: [
    RESOURCE_FAMILIES.followUps,
    RESOURCE_FAMILIES.leads,
    RESOURCE_FAMILIES.customers,
    RESOURCE_FAMILIES.overview,
  ],
  [RESOURCE_FAMILIES.campaigns]: [
    RESOURCE_FAMILIES.campaigns,
    RESOURCE_FAMILIES.overview,
    RESOURCE_FAMILIES.analytics,
    RESOURCE_FAMILIES.customers,
    RESOURCE_FAMILIES.leads,
  ],
  [RESOURCE_FAMILIES.projects]: [
    RESOURCE_FAMILIES.projects,
    RESOURCE_FAMILIES.leads,
    RESOURCE_FAMILIES.customers,
    RESOURCE_FAMILIES.overview,
    RESOURCE_FAMILIES.state,
  ],
  [RESOURCE_FAMILIES.admin]: [RESOURCE_FAMILIES.admin, RESOURCE_FAMILIES.auth],
  [RESOURCE_FAMILIES.auth]: [RESOURCE_FAMILIES.auth],
  [RESOURCE_FAMILIES.state]: [RESOURCE_FAMILIES.state],
  [RESOURCE_FAMILIES.overview]: [RESOURCE_FAMILIES.overview],
  [RESOURCE_FAMILIES.analytics]: [RESOURCE_FAMILIES.analytics],
};

export const FAMILY_READ_PERMISSION: Record<string, string> = {
  [RESOURCE_FAMILIES.customers]: 'customers.read',
  [RESOURCE_FAMILIES.leads]: 'leads.read',
  [RESOURCE_FAMILIES.units]: 'customers.read',
  [RESOURCE_FAMILIES.followUps]: 'leads.follow_up',
  [RESOURCE_FAMILIES.campaigns]: 'advertising.read',
  [RESOURCE_FAMILIES.overview]: 'customers.read',
  [RESOURCE_FAMILIES.analytics]: 'crm.analytics.read',
  [RESOURCE_FAMILIES.projects]: 'projects.read',
  [RESOURCE_FAMILIES.admin]: 'users.read',
  [RESOURCE_FAMILIES.auth]: 'users.read',
  [RESOURCE_FAMILIES.state]: 'projects.read',
};

export const HEAVY_FAMILIES = new Set<string>([RESOURCE_FAMILIES.analytics]);

export function dependentsOf(family: string): string[] {
  return DEPENDENTS[family] ? [...DEPENDENTS[family]] : [family];
}

export function expandFamilies(families: string[]): string[] {
  const out = new Set<string>();
  for (const family of families) {
    for (const item of dependentsOf(family)) out.add(item);
  }
  return [...out];
}

export function isRegisteredFamily(family: string): boolean {
  return Boolean(DEPENDENTS[family]);
}
