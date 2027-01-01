import { downloadCsv, dyarRequest, type DyarRequestInit } from './dyar-api';
import { fetchPage, toQuery, type PageResult } from './module-api';
import type {
  TechBoqDetail,
  TechBoqLine,
  TechBoqRow,
  TechDrawingDetail,
  TechDrawingRow,
  TechEngineer,
  TechOverview,
  TechProduct,
  TechRoomDetail,
  TechRoomRow,
  TechSurveyRow,
  TechUom,
  TechWorkspaceDetail,
  TechWorkspaceRow,
} from './tech-types';

export type { PageResult };
export type {
  TechBoqDetail,
  TechBoqLine,
  TechBoqRow,
  TechDrawingDetail,
  TechDrawingRow,
  TechOverview,
  TechRoomDetail,
  TechRoomRow,
  TechSurveyRow,
  TechWorkspaceDetail,
  TechWorkspaceRow,
};

export function getTechOverview(init: DyarRequestInit = {}) {
  return dyarRequest<TechOverview>('/api/tech/overview', init);
}

export function listTechWorkspaces(
  params: Record<string, string | number | undefined> = {},
  init: DyarRequestInit = {}
) {
  return fetchPage<TechWorkspaceRow>('/api/tech/workspaces', params, init);
}

export function getTechWorkspace(id: string, init: DyarRequestInit = {}) {
  return dyarRequest<TechWorkspaceDetail>(`/api/tech/workspaces/${encodeURIComponent(id)}`, init);
}

export function requestTechnicalWork(body: {
  leadId: string;
  managerUserId: string;
  notes?: string;
  requestSurvey?: boolean;
  engineerUserId?: string;
  scheduledAt?: string;
  requestDrawing?: boolean;
  drawingTitle?: string;
  drawingKind?: '2d' | '3d';
}) {
  return dyarRequest('/api/tech/workspaces/request', { method: 'POST', body: JSON.stringify(body) });
}

export function listTechSurveys(params: Record<string, string | number | undefined> = {}, init: DyarRequestInit = {}) {
  return fetchPage<TechSurveyRow>('/api/tech/surveys', params, init);
}

export function getTechSurvey(id: string, init: DyarRequestInit = {}) {
  return dyarRequest<TechSurveyRow>(`/api/tech/surveys/${encodeURIComponent(id)}`, init);
}

export function createTechSurvey(body: {
  projectId: string;
  engineerUserId: string;
  scheduledAt: string;
  notes?: string;
}) {
  return dyarRequest('/api/tech/surveys', { method: 'POST', body: JSON.stringify(body) });
}

export function patchTechSurvey(id: string, body: { scheduledAt: string; notes?: string }) {
  return dyarRequest(`/api/tech/surveys/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) });
}

export function approveTechSurvey(id: string) {
  return dyarRequest(`/api/tech/surveys/${encodeURIComponent(id)}/approve`, { method: 'POST', body: '{}' });
}

export function completeTechSurvey(
  id: string,
  body: {
    registeredAreaM2?: string;
    measuredAreaM2?: string;
    floorNotes?: string;
    wallNotes?: string;
    electricalNotes?: string;
    plumbingNotes?: string;
    generalNotes?: string;
    notes?: string;
  }
) {
  return dyarRequest(`/api/tech/surveys/${encodeURIComponent(id)}/complete`, { method: 'POST', body: JSON.stringify(body) });
}

export function cancelTechSurvey(id: string) {
  return dyarRequest(`/api/tech/surveys/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: '{}' });
}

export function listTechDrawings(params: Record<string, string | number | undefined> = {}, init: DyarRequestInit = {}) {
  return fetchPage<TechDrawingRow>('/api/tech/drawings', params, init);
}

export function getTechDrawing(id: string, init: DyarRequestInit = {}) {
  return dyarRequest<TechDrawingDetail>(`/api/tech/drawings/${encodeURIComponent(id)}`, init);
}

export function createTechDrawing(body: {
  projectId: string;
  title: string;
  drawingKind: '2d' | '3d';
  discipline?: string;
  assignedUserId?: string;
}) {
  return dyarRequest('/api/tech/drawings', { method: 'POST', body: JSON.stringify(body) });
}

export function reviewTechDrawing(id: string, body: { action: 'approve' | 'request_revision'; notes?: string }) {
  return dyarRequest(`/api/tech/drawings/${encodeURIComponent(id)}/review`, { method: 'POST', body: JSON.stringify(body) });
}

export async function uploadDrawingRevision(id: string, file: File, notes?: string) {
  const headers: Record<string, string> = {
    'x-dyar-filename': encodeURIComponent(file.name),
    'Content-Type': file.type || 'application/octet-stream',
  };
  const qs = notes ? toQuery({ notes }) : '';
  return dyarRequest(`/api/tech/drawings/${encodeURIComponent(id)}/revisions${qs}`, {
    method: 'POST',
    headers,
    body: file,
  });
}

export function listTechRooms(params: Record<string, string | number | undefined> = {}, init: DyarRequestInit = {}) {
  return fetchPage<TechRoomRow>('/api/tech/requirements', params, init);
}

export function getTechRoom(id: string, init: DyarRequestInit = {}) {
  return dyarRequest<TechRoomDetail>(`/api/tech/requirements/${encodeURIComponent(id)}`, init);
}

export function upsertTechRoom(body: {
  projectId: string;
  name: string;
  roomType?: string;
  notes?: string;
  areaM2?: string;
}) {
  return dyarRequest('/api/tech/requirements/rooms', { method: 'POST', body: JSON.stringify(body) });
}

export function addTechRequirement(body: {
  roomId: string;
  description: string;
  quantity?: string;
  uomId?: string;
  productId?: string;
  notes?: string;
}) {
  return dyarRequest('/api/tech/requirements', { method: 'POST', body: JSON.stringify(body) });
}

export function updateTechRequirement(
  id: string,
  body: { description?: string; quantity?: string; uomId?: string; notes?: string; status?: string }
) {
  return dyarRequest(`/api/tech/requirements/items/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) });
}

export function cloneTechBoq(id: string) {
  return dyarRequest(`/api/tech/boq/${encodeURIComponent(id)}/clone`, { method: 'POST', body: '{}' });
}

export async function uploadSurveyDocument(id: string, file: File) {
  return dyarRequest(`/api/tech/surveys/${encodeURIComponent(id)}/documents`, {
    method: 'POST',
    headers: {
      'x-dyar-filename': encodeURIComponent(file.name),
      'Content-Type': file.type || 'application/octet-stream',
    },
    body: file,
  });
}

export function listTechBoqs(params: Record<string, string | number | undefined> = {}, init: DyarRequestInit = {}) {
  return fetchPage<TechBoqRow>('/api/tech/boq', params, init);
}

export function getTechBoq(id: string, init: DyarRequestInit = {}) {
  return dyarRequest<TechBoqDetail>(`/api/tech/boq/${encodeURIComponent(id)}`, init);
}

export function createTechBoq(body: { projectId: string; title?: string }) {
  return dyarRequest('/api/tech/boq', { method: 'POST', body: JSON.stringify(body) });
}

export function upsertTechBoqLine(
  boqId: string,
  body: {
    id?: string;
    description: string;
    quantity: string;
    uomId: string;
    quantitySource?: string;
    workCategory?: string;
    productId?: string;
    drawingId?: string;
    notes?: string;
  }
) {
  return dyarRequest(`/api/tech/boq/${encodeURIComponent(boqId)}/lines`, { method: 'POST', body: JSON.stringify(body) });
}

export function deleteTechBoqLine(boqId: string, lineId: string) {
  return dyarRequest(`/api/tech/boq/${encodeURIComponent(boqId)}/lines/${encodeURIComponent(lineId)}`, { method: 'DELETE' });
}

export function submitTechBoq(id: string) {
  return dyarRequest(`/api/tech/boq/${encodeURIComponent(id)}/submit`, { method: 'POST', body: '{}' });
}

export function approveTechBoq(id: string) {
  return dyarRequest(`/api/tech/boq/${encodeURIComponent(id)}/approve`, { method: 'POST', body: '{}' });
}

export function handoffTechBoq(id: string) {
  return dyarRequest(`/api/tech/boq/${encodeURIComponent(id)}/handoff`, { method: 'POST', body: '{}' });
}

export function listTechEngineers(init: DyarRequestInit = {}) {
  return dyarRequest<{ items: TechEngineer[] }>('/api/tech/engineers', init);
}

export function listTechProducts(q: string, init: DyarRequestInit = {}) {
  return fetchPage<TechProduct>('/api/tech/products', { q, limit: 25 }, init);
}

export function listTechUom(init: DyarRequestInit = {}) {
  return dyarRequest<{ items: TechUom[] }>('/api/tech/uom', init);
}

export function downloadTechFile(fileId: string, filename: string) {
  return downloadCsv(`/api/tech/files/${encodeURIComponent(fileId)}`, filename);
}
