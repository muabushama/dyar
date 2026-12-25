export type TechSurveyStatus =
  | 'pending_approval'
  | 'proposed'
  | 'scheduled'
  | 'completed'
  | 'cancelled'
  | string;

export type TechDrawingStatus = 'draft' | 'pending' | 'in_review' | 'revision_requested' | 'approved' | 'issued' | string;
export type TechBoqStatus = 'draft' | 'in_review' | 'approved' | 'handed_off' | string;
export type TechRequirementStatus = 'draft' | 'confirmed' | 'cancelled' | string;

export interface TechOverviewCounts {
  workspaces: number;
  upcomingSurveys: number;
  surveysAwaitingApproval: number;
  pendingDrawings: number;
  drawingsAwaitingReview: number;
  incompleteRequirements: number;
  draftBoqs: number;
  boqsAwaitingReview: number;
}

export interface TechIncomingProject {
  id: string;
  code: string;
  ar_name?: string;
  en_name?: string;
  commercial_status?: string;
  created_at?: string;
  customer_name?: string | null;
}

export interface TechOverview {
  counts: TechOverviewCounts;
  incoming: TechIncomingProject[];
  upcomingSurveys: TechSurveyRow[];
  recentDrawings: TechDrawingRow[];
  recentBoqs: TechBoqRow[];
}

export interface TechWorkspaceRow {
  id: string;
  project_id?: string;
  code: string;
  ar_name?: string;
  en_name?: string;
  status?: string;
  commercial_status?: string;
  created_at?: string;
  customer_name?: string | null;
  customer_code?: string | null;
  unit_code?: string | null;
  contract?: string;
  cost?: string;
  profit?: string;
}

export interface TechWorkspaceDetail {
  project: TechWorkspaceRow & { id: string; uid?: string };
  surveys: Array<{ id: string; code: string; status: string; scheduled_at?: string }>;
  drawings: Array<{ id: string; code: string; title?: string; drawing_kind?: string; status: string; current_revision_no?: number }>;
  rooms: Array<{ id: string; name: string; room_type?: string; area_m2?: string }>;
  boqs: Array<{ id: string; code: string; version_no?: number; status: string }>;
}

export interface TechSurveyRow {
  id: string;
  code: string;
  projectId?: string;
  projectCode?: string;
  customerName?: string | null;
  engineerUserId?: string | null;
  engineerAr?: string | null;
  engineerEn?: string | null;
  scheduledAt?: string | null;
  status: TechSurveyStatus;
  notes?: string | null;
  registeredAreaM2?: string | null;
  measuredAreaM2?: string | null;
  floorNotes?: string | null;
  wallNotes?: string | null;
  electricalNotes?: string | null;
  plumbingNotes?: string | null;
  generalNotes?: string | null;
  completedAt?: string | null;
  cancelledAt?: string | null;
  documents?: TechFileRef[];
  history?: Array<{ proposed_at?: string; status?: string; request_source?: string }>;
}

export interface TechFileRef {
  file_id: string;
  original_name?: string;
  mime_type?: string;
  byte_size?: string | number;
  previewable?: boolean;
}

export interface TechDrawingRow {
  id: string;
  code: string;
  title?: string;
  drawing_kind?: string;
  status: TechDrawingStatus;
  current_revision_no?: number;
  project_id?: string;
  project_code?: string;
}

export interface TechDrawingDetail {
  drawing: TechDrawingRow & Record<string, unknown>;
  revisions: Array<
    TechFileRef & {
      id: string;
      revision_no?: number;
      status?: string;
      notes?: string | null;
      created_at?: string;
    }
  >;
}

export interface TechRoomRow {
  id: string;
  name: string;
  room_type?: string;
  area_m2?: string | null;
  notes?: string | null;
  project_id?: string;
  project_code?: string;
}

export interface TechRequirementRow {
  id: string;
  trade?: string | null;
  category?: string | null;
  description?: string;
  quantity?: string | null;
  status?: TechRequirementStatus;
  notes?: string | null;
  product_id?: string | null;
  product_name?: string | null;
  uom_code?: string | null;
  drawing_id?: string | null;
}

export interface TechRoomDetail {
  room: TechRoomRow & { project_uid?: string; project_code?: string };
  requirements: TechRequirementRow[];
}

export interface TechBoqRow {
  id: string;
  code: string;
  version_no?: number;
  status: TechBoqStatus;
  title?: string | null;
  project_id?: string;
  project_code?: string;
}

export interface TechBoqLine {
  id: string;
  item_code?: string | null;
  work_category?: string | null;
  description?: string;
  quantity: string;
  measurement_basis?: string | null;
  notes?: string | null;
  drawing_id?: string | null;
  room_requirement_id?: string | null;
  product_id?: string | null;
  uom_id?: string;
  uom_code: string;
  uom_name?: string;
  product_name?: string | null;
}

export interface TechQuantityTotal {
  uom: string;
  quantity: string;
}

export interface TechBoqDetail {
  boq: TechBoqRow & { project_uid?: string };
  lines: TechBoqLine[];
  quantityTotals: TechQuantityTotal[];
  versions: Array<{ id: string; code: string; version_no?: number; status: string; created_at?: string }>;
  financialsVisible: boolean;
}

export interface TechEngineer {
  id: string;
  arName: string;
  enName: string;
}

export interface TechUom {
  id: string;
  code: string;
  name: string;
}

export interface TechProduct {
  id: string;
  sku?: string;
  name?: string;
}
