import { dyarRequest, type DyarRequestInit } from './dyar-api';
import { fetchPage, toQuery, type PageResult } from './module-api';
import type { CrmProject } from './crm-api';

export type ProjectListItem = CrmProject & {
  current_stage_ar?: string | null;
  current_stage_en?: string | null;
  planned_start?: string | null;
  planned_end?: string | null;
};

export type ProjectPaymentStage = {
  id: string;
  sequence_no: number;
  name: string;
  due_on: string | null;
  amount: string | null;
  percent: string | number | null;
  payment_status: 'unavailable' | 'unverified' | 'recorded';
  allocated: string | null;
};

export type ProjectStage = {
  id: string;
  sequence_no: number;
  name: string;
  ar_name: string;
  en_name: string;
  status: 'pending' | 'in_progress' | 'completed' | 'blocked';
  planned_start: string | null;
  planned_end: string | null;
  progress: string | number | null;
  blocker_note: string | null;
  notes: string | null;
  completed_at: string | null;
  handed_over_at: string | null;
  responsible_user_id: string | null;
  responsible_ar?: string | null;
  responsible_en?: string | null;
};

export type ProjectMember = {
  id: string;
  user_id: string;
  role_code: string;
  ar_name: string;
  en_name: string;
  username: string;
};

export type ProjectTask = {
  id: string | number;
  code: string;
  ar_title: string;
  en_title: string;
  deadline: string;
  status: 'inProgress' | 'done';
  assignee_user_id: string | null;
  assignee_ar?: string | null;
  assignee_en?: string | null;
};

export type ProjectWorkspace = ProjectListItem & {
  stages: ProjectStage[];
  members: ProjectMember[];
  unit: { id: string; unit_code?: string; address_line?: string; unit_type?: string; area_m2?: string } | null;
  approvedContract: { id: string; status: string; contractualAmount: string | null; revisedAmount: string | null } | null;
  addenda: Array<{ id: string; status: string; sellingAmount: string | null }>;
  boq: { id: string; version_no: number; status: string } | null;
  paymentStages: ProjectPaymentStage[];
  schemaReady?: boolean;
};

export type ProjectListPage = PageResult<ProjectListItem> & {
  totals?: {
    total: number;
    active: number;
    delayed: number;
    completed: number;
    contractValue: string | null;
  };
  schemaReady?: boolean;
};

export function listProjectsPage(
  params: Record<string, string | number | undefined> = {},
  init: DyarRequestInit = {}
) {
  return fetchPage<ProjectListItem>('/api/projects', params, init) as Promise<ProjectListPage>;
}

export function getProjectWorkspace(id: string, init: DyarRequestInit = {}) {
  return dyarRequest<ProjectWorkspace>(`/api/projects/${encodeURIComponent(id)}`, init);
}

export function patchProject(id: string, body: Record<string, unknown>) {
  return dyarRequest<ProjectWorkspace>(`/api/projects/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function createProjectStage(projectId: string, body: Record<string, unknown>) {
  return dyarRequest<{ items: ProjectStage[] }>(`/api/projects/${encodeURIComponent(projectId)}/stages`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function patchProjectStage(projectId: string, stageId: string, body: Record<string, unknown>) {
  return dyarRequest<{ items: ProjectStage[] }>(
    `/api/projects/${encodeURIComponent(projectId)}/stages/${encodeURIComponent(stageId)}`,
    { method: 'PATCH', body: JSON.stringify(body) }
  );
}

export function completeProjectStage(projectId: string, stageId: string) {
  return dyarRequest<{ items: ProjectStage[] }>(
    `/api/projects/${encodeURIComponent(projectId)}/stages/${encodeURIComponent(stageId)}/complete`,
    { method: 'POST' }
  );
}

export function handoverProjectStage(projectId: string, stageId: string) {
  return dyarRequest<{ items: ProjectStage[] }>(
    `/api/projects/${encodeURIComponent(projectId)}/stages/${encodeURIComponent(stageId)}/handover`,
    { method: 'POST' }
  );
}

export function addProjectMember(projectId: string, body: { userId: string; roleCode: string }) {
  return dyarRequest<ProjectWorkspace>(`/api/projects/${encodeURIComponent(projectId)}/members`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function removeProjectMember(projectId: string, memberId: string) {
  return dyarRequest<ProjectWorkspace>(
    `/api/projects/${encodeURIComponent(projectId)}/members/${encodeURIComponent(memberId)}`,
    { method: 'DELETE' }
  );
}

export function listProjectTasks(projectId: string, init: DyarRequestInit = {}) {
  return dyarRequest<{ items: ProjectTask[] }>(`/api/projects/${encodeURIComponent(projectId)}/tasks${toQuery({})}`, init);
}

export function createProjectTask(projectId: string, body: { title: string; assigneeUserId: string; deadline: string }) {
  return dyarRequest<{ items: ProjectTask[] }>(`/api/projects/${encodeURIComponent(projectId)}/tasks`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function completeProjectTask(projectId: string, taskId: string) {
  return dyarRequest<{ items: ProjectTask[] }>(
    `/api/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}/complete`,
    { method: 'POST' }
  );
}
