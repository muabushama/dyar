import type { ModuleId } from '@/lib/dyar-types';

export const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type CrmTab = 'overview' | 'customers' | 'leads' | 'units' | 'calendar' | 'campaigns' | 'analytics' | 'profile';
export type TechTab = 'overview' | 'workspaces' | 'surveys' | 'drawings' | 'requirements' | 'boq';
export type QuotesTab = 'overview' | 'requests' | 'pricing' | 'quotations' | 'contracts' | 'addenda';

export type AppLocation = {
  module: ModuleId;
  crmTab: CrmTab;
  techTab: TechTab;
  quotesTab: QuotesTab;
  recordId: string | null;
  projectId: string | null;
  view: string | null;
  href: string;
  valid: boolean;
};

const MODULE_PATHS: Record<ModuleId, string> = {
  overview: '/overview',
  sales: '/crm',
  tech: '/tech',
  quotes: '/quotes',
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

const ALLOWED_VIEWS = new Set(['kanban', 'table', 'agenda', 'calendar', 'ir', 'dsr', 'snag', 'mr', 'summary', 'stages', 'team']);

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

const QUOTES_TABS: Record<string, QuotesTab> = {
  overview: 'overview',
  requests: 'requests',
  pricing: 'pricing',
  quotations: 'quotations',
  contracts: 'contracts',
  addenda: 'addenda',
};

const QUOTES_TAB_TO_SEGMENT: Record<QuotesTab, string> = {
  overview: 'overview',
  requests: 'requests',
  pricing: 'pricing',
  quotations: 'quotations',
  contracts: 'contracts',
  addenda: 'addenda',
};

export function isUuid(value: string | null | undefined): value is string {
  return Boolean(value && UUID_RE.test(value));
}

/** Technical Office records may be UUID, bigint drawing ids, or human codes (SRV-001, BOQ-004). */
export function isTechRecordId(value: string | null | undefined): value is string {
  if (!value) return false;
  if (isUuid(value)) return true;
  if (/^\d{1,18}$/.test(value)) return true;
  return /^[A-Za-z]{2,8}-[\w.-]+$/.test(value);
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

export type ProjectTab = 'summary' | 'stages' | 'team';

export function hrefForProject(recordId?: string | null, tab?: ProjectTab | null): string {
  const path = isUuid(recordId) ? `/projects/${recordId}` : '/projects';
  if (tab && tab !== 'summary') return `${path}?view=${tab}`;
  return path;
}

export function hrefForTechTab(
  tab: TechTab,
  recordId?: string | null,
  extra?: { project?: string | null; view?: string | null }
): string {
  let path = '/tech';
  if (tab !== 'overview') {
    const segment = TECH_TAB_TO_SEGMENT[tab];
    path = isTechRecordId(recordId) ? `/tech/${segment}/${encodeURIComponent(recordId)}` : `/tech/${segment}`;
  }
  const params = new URLSearchParams();
  if (extra?.project) params.set('project', extra.project);
  if (extra?.view && ALLOWED_VIEWS.has(extra.view)) params.set('view', extra.view);
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

export function hrefForQuotesTab(
  tab: QuotesTab,
  recordId?: string | null,
  extra?: { project?: string | null; view?: string | null }
): string {
  let path = '/quotes';
  if (tab !== 'overview') {
    const segment = QUOTES_TAB_TO_SEGMENT[tab];
    path = isTechRecordId(recordId) ? `/quotes/${segment}/${encodeURIComponent(recordId)}` : `/quotes/${segment}`;
  }
  const params = new URLSearchParams();
  if (extra?.project) params.set('project', extra.project);
  if (extra?.view && ALLOWED_VIEWS.has(extra.view)) params.set('view', extra.view);
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

export function parseAppLocation(pathname: string, search = ''): AppLocation {
  const path = pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const viewRaw = params.get('view');
  const view = viewRaw && ALLOWED_VIEWS.has(viewRaw) ? viewRaw : null;
  const projectId = params.get('project');
  const parts = path.split('/').filter(Boolean);

  const invalid = (module: ModuleId, extra: Partial<AppLocation> = {}): AppLocation => ({
    module,
    crmTab: 'overview',
    techTab: 'overview',
    quotesTab: 'overview',
    recordId: null,
    projectId,
    view,
    href: path,
    valid: false,
    ...extra,
  });

  const base = { recordId: null as string | null, projectId, view, quotesTab: 'overview' as QuotesTab };

  if (parts.length === 0 || (parts.length === 1 && parts[0] === 'overview')) {
    return {
      module: 'overview',
      crmTab: 'overview',
      techTab: 'overview',
      ...base,
      href: path === '/' ? '/overview' : path,
      valid: true,
    };
  }

  if (parts[0] === 'crm') {
    if (parts.length === 1 || (parts.length === 2 && (parts[1] === 'overview' || parts[1] === ''))) {
      return { module: 'sales', crmTab: 'overview', techTab: 'overview', ...base, href: path, valid: true };
    }
    const tab = CRM_TABS[parts[1]];
    if (!tab) return invalid('sales');
    if (parts.length === 2) {
      return { module: 'sales', crmTab: tab, techTab: 'overview', ...base, href: path, valid: true };
    }
    if (parts.length === 3 && isUuid(parts[2])) {
      if (parts[1] === 'customers') {
        return { module: 'sales', crmTab: 'profile', techTab: 'overview', ...base, recordId: parts[2], href: path, valid: true };
      }
      if (parts[1] === 'campaigns') {
        return { module: 'sales', crmTab: 'campaigns', techTab: 'overview', ...base, recordId: parts[2], href: path, valid: true };
      }
      if (parts[1] === 'opportunities') {
        return { module: 'sales', crmTab: 'leads', techTab: 'overview', ...base, recordId: parts[2], href: path, valid: true };
      }
      if (parts[1] === 'units') {
        return { module: 'sales', crmTab: 'units', techTab: 'overview', ...base, recordId: parts[2], href: path, valid: true };
      }
    }
    return invalid('sales', { crmTab: tab });
  }

  if (parts[0] === 'tech') {
    if (parts.length === 1 || (parts.length === 2 && parts[1] === 'overview')) {
      return { module: 'tech', crmTab: 'overview', techTab: 'overview', ...base, href: path, valid: true };
    }
    const tab = TECH_TABS[parts[1]];
    if (!tab) return invalid('tech');
    if (parts.length === 2) {
      return { module: 'tech', crmTab: 'overview', techTab: tab, ...base, href: path, valid: true };
    }
    if (parts.length === 3) {
      const recordId = decodeURIComponent(parts[2]);
      if (isTechRecordId(recordId)) {
        return { module: 'tech', crmTab: 'overview', techTab: tab, ...base, recordId, href: path, valid: true };
      }
    }
    return invalid('tech', { techTab: tab });
  }

  if (parts[0] === 'quotes') {
    if (parts.length === 1 || (parts.length === 2 && parts[1] === 'overview')) {
      return { module: 'quotes', crmTab: 'overview', techTab: 'overview', ...base, href: path, valid: true };
    }
    const tab = QUOTES_TABS[parts[1]];
    if (!tab) return invalid('quotes');
    if (parts.length === 2) {
      return { module: 'quotes', crmTab: 'overview', techTab: 'overview', ...base, quotesTab: tab, href: path, valid: true };
    }
    if (parts.length === 3) {
      const recordId = decodeURIComponent(parts[2]);
      if (isTechRecordId(recordId)) {
        return { module: 'quotes', crmTab: 'overview', techTab: 'overview', ...base, quotesTab: tab, recordId, href: path, valid: true };
      }
    }
    return invalid('quotes', { quotesTab: tab });
  }

  const moduleId = PATH_TO_MODULE.get(parts[0]);
  if (!moduleId) return invalid('overview');
  if (parts.length === 1) {
    return { module: moduleId, crmTab: 'overview', techTab: 'overview', ...base, href: path, valid: true };
  }
  if (parts.length === 2 && isUuid(parts[1]) && (moduleId === 'projects' || moduleId === 'qc')) {
    return { module: moduleId, crmTab: 'overview', techTab: 'overview', ...base, recordId: parts[1], href: path, valid: true };
  }
  return invalid(moduleId);
}

export function withView(href: string, view: string | null): string {
  if (!view || !ALLOWED_VIEWS.has(view)) return href;
  const url = new URL(href, 'http://dyar.local');
  url.searchParams.set('view', view);
  return `${url.pathname}?${url.searchParams.toString()}`;
}
