import { dyarRequest, type DyarRequestInit } from './dyar-api';
import { fetchPage, toQuery, type PageResult } from './module-api';

export type { PageResult };

export interface CrmLookup {
  category: string;
  code: string;
  arName: string;
  enName: string;
  isActive?: boolean;
}

export interface CrmAssignee {
  id: string;
  arName: string;
  enName: string;
  departmentAr?: string | null;
  departmentEn?: string | null;
  roleAr?: string | null;
  roleEn?: string | null;
}

export interface CrmCustomer {
  id: string;
  code: string;
  fullName: string;
  phone: string;
  email: string | null;
  customerType: string | null;
  source: string | null;
  campaignId: string | null;
  campaignCode?: string | null;
  campaignName?: string | null;
  status: string;
  notes: string | null;
  assignedUserId: string | null;
  assignedArName?: string | null;
  assignedEnName?: string | null;
  firstConvertedAt: string | null;
  createdAt: string;
  unitCount?: number;
  leadCount?: number;
  latestFollowUp?: string | null;
  extraPhones?: Array<{ id: string; phone: string; label: string | null }>;
}

export interface CrmLead {
  id: string;
  code: string;
  ar_name: string;
  en_name: string;
  phone: string;
  ar_loc: string;
  en_loc: string;
  area: string;
  ar_finish: string;
  en_finish: string;
  status: string;
  follow_up: string | null;
  customer_id: string | null;
  unit_id: string | null;
  campaign_id: string | null;
  assigned_user_id: string | null;
  source: string | null;
  lost_reason: string | null;
  converted_at: string | null;
  converted_project_id: string | null;
  preliminary_project_id: string | null;
  customer_code?: string | null;
  preliminary_project_code?: string | null;
  converted_project_code?: string | null;
  archived_at: string | null;
  created_at: string;
}

export interface CrmFollowUp {
  id: string;
  code: string;
  follow_date: string;
  follow_time?: string | null;
  channel?: string | null;
  status: string;
  state: string;
  ar_note: string | null;
  en_note: string | null;
  lead_code: string;
  ar_name?: string;
  en_name?: string;
  customer_id?: string | null;
  customer_name?: string | null;
  customer_code?: string | null;
  assigned_ar?: string | null;
  assigned_en?: string | null;
  lead_id?: string | null;
  unit_id?: string | null;
}

export interface CrmUnit {
  id: string;
  customer_id: string;
  customer_code?: string;
  customer_name?: string;
  lead_count?: string | number;
  project_count?: string | number;
  address: string;
  area_name: string | null;
  unit_type: string;
  area_m2: string | null;
  finishing_status: string | null;
  requested_work: string | null;
  survey_notes: string | null;
  created_at: string;
}

export interface CrmCampaign {
  id: string;
  code: string;
  name: string;
  platform: string | null;
  starts_on: string | null;
  ends_on: string | null;
  status: string;
  owner_user_id: string | null;
  notes: string | null;
  description?: string | null;
  budget_amount?: string | null;
  actual_spend?: string | null;
  created_at: string;
}

export interface CrmProject {
  id: string | number;
  uid?: string;
  code: string;
  ar_name: string;
  en_name: string;
  ar_client: string;
  en_client: string;
  ar_pm: string;
  en_pm: string;
  contract: string | number | null;
  cost: string | number | null;
  profit: string | number | null;
  completion: string | number;
  status: 'onTrack' | 'delayed' | 'atRisk';
  deadline: string | null;
  commercial_status?: 'preliminary' | 'contracted';
  manager_user_id?: string | null;
  lead_id?: string | number | null;
  customer_id?: string | null;
}

export function listCrmLookups() {
  return dyarRequest<{ items: CrmLookup[] }>('/api/crm/lookups');
}

export function listAssignees(q?: string, purpose = 'sales') {
  return dyarRequest<{ items: CrmAssignee[] }>(`/api/crm/users/assignees${toQuery({ q, purpose, limit: 100 })}`);
}

export function listCustomers(params: Record<string, string | number | undefined> = {}, init: DyarRequestInit = {}) {
  return fetchPage<CrmCustomer>('/api/crm/customers', params, init);
}

export function getCustomer(id: string) {
  return dyarRequest<CrmCustomer>(`/api/crm/customers/${encodeURIComponent(id)}`);
}

export function getCustomerProfile(id: string, init: DyarRequestInit = {}) {
  return dyarRequest<{
    customer: CrmCustomer;
    units: CrmUnit[];
    leads: CrmLead[];
    projects: Array<Record<string, unknown>>;
    followUps: CrmFollowUp[];
    interactions: Array<Record<string, unknown>>;
    lifecycleHistory: Array<Record<string, unknown>>;
  }>(`/api/crm/customers/${encodeURIComponent(id)}/profile`, init);
}

export function createCustomer(body: Record<string, unknown>) {
  return dyarRequest<CrmCustomer>('/api/crm/customers', { method: 'POST', body: JSON.stringify(body) });
}

export function updateCustomer(id: string, body: Record<string, unknown>) {
  return dyarRequest<CrmCustomer>(`/api/crm/customers/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function archiveCustomer(id: string) {
  return dyarRequest(`/api/crm/customers/${encodeURIComponent(id)}/archive`, { method: 'POST' });
}

export function mergeCustomers(winnerId: string, loserId: string) {
  return dyarRequest(`/api/crm/customers/${encodeURIComponent(winnerId)}/merge`, {
    method: 'POST',
    body: JSON.stringify({ loserId }),
  });
}

export function listLeads(params: Record<string, string | number | undefined> = {}, init: DyarRequestInit = {}) {
  return fetchPage<CrmLead>('/api/crm/leads', params, init);
}

export function getLead(id: string) {
  return dyarRequest<CrmLead & { history: unknown[]; followUps: CrmFollowUp[] }>(
    `/api/crm/leads/${encodeURIComponent(id)}`
  );
}

export function createLead(body: Record<string, unknown>) {
  return dyarRequest<CrmLead>('/api/crm/leads', { method: 'POST', body: JSON.stringify(body) });
}

export function patchLead(id: string, body: Record<string, unknown>) {
  return dyarRequest<CrmLead>(`/api/crm/leads/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function archiveLead(id: string) {
  return dyarRequest(`/api/crm/leads/${encodeURIComponent(id)}/archive`, { method: 'POST' });
}

export function stageLead(id: string, body: { status: string; lostReason?: string }) {
  return dyarRequest<CrmLead>(`/api/crm/leads/${encodeURIComponent(id)}/stage`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function scheduleLeadFollowUp(
  id: string,
  body: { date: string; note: string; time?: string; channel?: string; assignedUserId?: string }
) {
  return dyarRequest<CrmLead>(`/api/crm/leads/${encodeURIComponent(id)}/follow-ups`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function initializeLeadProject(id: string, managerUserId: string) {
  return dyarRequest(`/api/crm/leads/${encodeURIComponent(id)}/initialize-project`, {
    method: 'POST',
    body: JSON.stringify({ managerUserId }),
  });
}

export function confirmLeadContract(id: string) {
  return dyarRequest(`/api/crm/leads/${encodeURIComponent(id)}/confirm-contract`, { method: 'POST' });
}

export function requestLeadSurvey(id: string, body: { scheduledAt: string; notes?: string }) {
  return dyarRequest(`/api/crm/leads/${encodeURIComponent(id)}/surveys`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function listFollowUps(params: Record<string, string | number | undefined> = {}, init: DyarRequestInit = {}) {
  return fetchPage<CrmFollowUp>('/api/crm/follow-ups', params, init);
}

export function completeFollowUp(id: string) {
  return dyarRequest(`/api/crm/follow-ups/${encodeURIComponent(id)}/complete`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function cancelFollowUp(id: string, reason: string) {
  return dyarRequest(`/api/crm/follow-ups/${encodeURIComponent(id)}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

export function rescheduleFollowUp(id: string, body: { date: string; note?: string }) {
  return dyarRequest(`/api/crm/follow-ups/${encodeURIComponent(id)}/reschedule`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function listUnits(params: Record<string, string | number | undefined> = {}, init: DyarRequestInit = {}) {
  return fetchPage<CrmUnit>('/api/crm/units', params, init);
}

export function createUnit(body: Record<string, unknown>) {
  return dyarRequest<CrmUnit>('/api/crm/units', { method: 'POST', body: JSON.stringify(body) });
}

export function patchUnit(id: string, body: Record<string, unknown>) {
  return dyarRequest<CrmUnit>(`/api/crm/units/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function archiveUnit(id: string) {
  return dyarRequest(`/api/crm/units/${encodeURIComponent(id)}/archive`, { method: 'POST' });
}

export function listCampaigns(params: Record<string, string | number | undefined> = {}, init: DyarRequestInit = {}) {
  return fetchPage<CrmCampaign>('/api/crm/campaigns', params, init);
}

export function createCampaign(body: Record<string, unknown>) {
  return dyarRequest<CrmCampaign>('/api/crm/campaigns', { method: 'POST', body: JSON.stringify(body) });
}

export function patchCampaign(id: string, body: Record<string, unknown>) {
  return dyarRequest<CrmCampaign>(`/api/crm/campaigns/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function archiveCampaign(id: string) {
  return dyarRequest(`/api/crm/campaigns/${encodeURIComponent(id)}/archive`, { method: 'POST' });
}

export function listProjects(params: Record<string, string | number | undefined> = {}, init: DyarRequestInit = {}) {
  return fetchPage<CrmProject>('/api/projects', params, init);
}

export function createPreliminaryProject(body: Record<string, unknown>) {
  return dyarRequest('/api/projects', { method: 'POST', body: JSON.stringify(body) });
}

export function getCrmAnalytics(params: Record<string, string | number | undefined> = {}, init: DyarRequestInit = {}) {
  return dyarRequest<Record<string, unknown>>(`/api/crm/analytics${toQuery(params)}`, init);
}

export function getCrmOverview(init: DyarRequestInit = {}) {
  return dyarRequest<Record<string, unknown>>('/api/crm/overview', init);
}

export function getCampaign(id: string) {
  return dyarRequest<CrmCampaign>(`/api/crm/campaigns/${encodeURIComponent(id)}`);
}

export function getCampaignPerformance(
  id: string,
  params: Record<string, string | number | undefined> = {},
  init: DyarRequestInit = {}
) {
  return dyarRequest<Record<string, unknown>>(
    `/api/crm/campaigns/${encodeURIComponent(id)}/performance${toQuery(params)}`,
    init
  );
}


export function listCustomerInteractions(customerId: string) {
  return dyarRequest<{ items: Array<Record<string, unknown>> }>(
    `/api/crm/customers/${encodeURIComponent(customerId)}/interactions`
  );
}

export function addCustomerInteraction(body: Record<string, unknown>) {
  return dyarRequest('/api/crm/interactions', { method: 'POST', body: JSON.stringify(body) });
}

export function sendDrawingRequest(leadId: string, types: string[]) {
  return dyarRequest(`/api/leads/${encodeURIComponent(leadId)}/drawing-requests`, {
    method: 'POST',
    body: JSON.stringify({ types }),
  });
}
