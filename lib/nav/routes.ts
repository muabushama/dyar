import type { ModuleId } from '@/lib/dyar-types';

export const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type CrmTab = 'overview' | 'customers' | 'leads' | 'units' | 'calendar' | 'campaigns' | 'analytics' | 'profile';
export type TechTab = 'overview' | 'workspaces' | 'surveys' | 'drawings' | 'requirements' | 'boq';

export type AppLocation = {
  module: ModuleId;
  crmTab: CrmTab;
  techTab: TechTab;
  recordId: string | null;
  view: string | null;
  href: string;
  valid: boolean;
};

const MODULE_PATHS: Record<ModuleId, string> = {
  overview: '/overview',
  sales: '/crm',
  tech: '/tech',
  qc: '/qc',
  projects: '/projects',
  field: '/field',
  portal: '/portal',
  procurement: '/procurement',
  warehouse: '/warehouse',
  contractors: '/contractors',
  accounting: '/accounting',
  hr: '/hr',
  reports: '/reports',
  tasks: '/tasks',
  settings: '/settings',
  admin: '/admin',
};

const PATH_TO_MODULE = new Map<string, ModuleId>(
  Object.entries(MODULE_PATHS).map(([moduleId, path]) => [path.slice(1), moduleId as ModuleId])
);

const CRM_TABS: Record<string, CrmTab> = {
  overview: 'overview',
  customers: 'customers',
  opportunities: 'leads',
  units: 'units',
  'follow-ups': 'calendar',
  campaigns: 'campaigns',
  analytics: 'analytics',
};

const TAB_TO_SEGMENT: Record<Exclude<CrmTab, 'profile'>, string> = {
  overview: 'overview',
  customers: 'customers',
  leads: 'opportunities',
  units: 'units',
  calendar: 'follow-ups',
  campaigns: 'campaigns',
  analytics: 'analytics',
};

const ALLOWED_VIEWS = new Set(['kanban', 'table', 'agenda', 'calendar', 'ir', 'dsr', 'snag', 'mr']);

const TECH_TABS: Record<string, TechTab> = {
  overview: 'overview',
  workspaces: 'workspaces',
  surveys: 'surveys',
  drawings: 'drawings',
  requirements: 'requirements',
  boq: 'boq',
};

const TECH_TAB_TO_SEGMENT: Record<TechTab, string> = {
  overview: 'overview',
  workspaces: 'workspaces',
  surveys: 'surveys',
  drawings: 'drawings',
  requirements: 'requirements',
  boq: 'boq',
};

export function isUuid(value: string | null | undefined): value is string {
  return Boolean(value && UUID_RE.test(value));
}

export function hrefForModule(module: ModuleId): string {
  return MODULE_PATHS[module] || '/overview';
}

export function hrefForCrmTab(tab: CrmTab, recordId?: string | null): string {
  if (tab === 'profile' && isUuid(recordId)) return `/crm/customers/${recordId}`;
  if (tab === 'profile') return '/crm/customers';
  const segment = TAB_TO_SEGMENT[tab];
  if (tab === 'campaigns' && isUuid(recordId)) return `/crm/campaigns/${recordId}`;
  return segment === 'overview' ? '/crm' : `/crm/${segment}`;
}

export function hrefForProject(recordId?: string | null): string {
  return isUuid(recordId) ? `/projects/${recordId}` : '/projects';
}

export function hrefForTechTab(tab: TechTab, recordId?: string | null): string {
  if (tab === 'overview') return '/tech';
  const segment = TECH_TAB_TO_SEGMENT[tab];
  if (isUuid(recordId)) return `/tech/${segment}/${recordId}`;
  return `/tech/${segment}`;
}

export function parseAppLocation(pathname: string, search = ''): AppLocation {
  const path = pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const viewRaw = params.get('view');
  const view = viewRaw && ALLOWED_VIEWS.has(viewRaw) ? viewRaw : null;
  const parts = path.split('/').filter(Boolean);

  const invalid = (module: ModuleId, extra: Partial<AppLocation> = {}): AppLocation => ({
    module,
    crmTab: 'overview',
    techTab: 'overview',
    recordId: null,
    view,
    href: path,
    valid: false,
    ...extra,
  });

  if (parts.length === 0 || (parts.length === 1 && parts[0] === 'overview')) {
    return {
      module: 'overview',
      crmTab: 'overview',
      techTab: 'overview',
      recordId: null,
      view,
      href: path === '/' ? '/overview' : path,
      valid: true,
    };
  }

  if (parts[0] === 'crm') {
    if (parts.length === 1 || (parts.length === 2 && (parts[1] === 'overview' || parts[1] === ''))) {
      return { module: 'sales', crmTab: 'overview', techTab: 'overview', recordId: null, view, href: path, valid: true };
    }
    const tab = CRM_TABS[parts[1]];
    if (!tab) return invalid('sales');
    if (parts.length === 2) {
      return { module: 'sales', crmTab: tab, techTab: 'overview', recordId: null, view, href: path, valid: true };
    }
    if (parts.length === 3 && isUuid(parts[2])) {
      if (parts[1] === 'customers') {
        return { module: 'sales', crmTab: 'profile', techTab: 'overview', recordId: parts[2], view, href: path, valid: true };
      }
      if (parts[1] === 'campaigns') {
        return { module: 'sales', crmTab: 'campaigns', techTab: 'overview', recordId: parts[2], view, href: path, valid: true };
      }
      if (parts[1] === 'opportunities') {
        return { module: 'sales', crmTab: 'leads', techTab: 'overview', recordId: parts[2], view, href: path, valid: true };
      }
      if (parts[1] === 'units') {
        return { module: 'sales', crmTab: 'units', techTab: 'overview', recordId: parts[2], view, href: path, valid: true };
      }
    }
    return invalid('sales', { crmTab: tab });
  }

  if (parts[0] === 'tech') {
    if (parts.length === 1 || (parts.length === 2 && parts[1] === 'overview')) {
      return { module: 'tech', crmTab: 'overview', techTab: 'overview', recordId: null, view, href: path, valid: true };
    }
    const tab = TECH_TABS[parts[1]];
    if (!tab) return invalid('tech');
    if (parts.length === 2) {
      return { module: 'tech', crmTab: 'overview', techTab: tab, recordId: null, view, href: path, valid: true };
    }
    if (parts.length === 3 && isUuid(parts[2])) {
      return { module: 'tech', crmTab: 'overview', techTab: tab, recordId: parts[2], view, href: path, valid: true };
    }
    return invalid('tech', { techTab: tab });
  }

  const moduleId = PATH_TO_MODULE.get(parts[0]);
  if (!moduleId) return invalid('overview');
  if (parts.length === 1) {
    return { module: moduleId, crmTab: 'overview', techTab: 'overview', recordId: null, view, href: path, valid: true };
  }
  if (parts.length === 2 && isUuid(parts[1]) && (moduleId === 'projects' || moduleId === 'qc')) {
    return { module: moduleId, crmTab: 'overview', techTab: 'overview', recordId: parts[1], view, href: path, valid: true };
  }
  return invalid(moduleId);
}

export function withView(href: string, view: string | null): string {
  if (!view || !ALLOWED_VIEWS.has(view)) return href;
  const url = new URL(href, 'http://dyar.local');
  url.searchParams.set('view', view);
  return `${url.pathname}?${url.searchParams.toString()}`;
}
