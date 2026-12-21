export type ScopeType =
  | 'all_resources'
  | 'assigned_projects'
  | 'selected_projects'
  | 'all_warehouses'
  | 'selected_warehouses'
  | 'own_department'
  | 'selected_departments'
  | 'own_assigned';

export interface AccessScope {
  id: string;
  scopeType: ScopeType;
  resourceId: string | null;
}

export interface AuthUser {
  id: string;
  username: string;
  arName: string;
  enName: string;
  email: string | null;
  phone: string;
  departmentId: string | null;
  isActive: boolean;
  isRoot: boolean;
  loginEnabled: boolean;
  mustResetPassword: boolean;
  lastLoginAt: string | null;
  roles: Array<{ id: string; code: string; arName: string; enName: string }>;
  grants: string[];
  denials: string[];
  effectivePermissions: string[];
  scopes: AccessScope[];
  sessionId: string;
}

export interface ResourceRef {
  projectId?: string | null;
  warehouseId?: string | null;
  departmentId?: string | null;
  assignedProjectIds?: string[];
}
