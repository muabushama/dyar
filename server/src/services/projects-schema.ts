import { query } from '../db.js';
import { failedDependency } from '../errors.js';

let ready: Promise<boolean> | null = null;

export async function isProjectManagementSchemaReady(): Promise<boolean> {
  if (!ready) {
    ready = query<{ ok: string }>(
      `select 1::text as ok
         from information_schema.columns handover
         join information_schema.columns assignee
           on assignee.table_schema = 'public'
          and assignee.table_name = 'tasks'
          and assignee.column_name = 'assignee_user_id'
         join information_schema.columns planned
           on planned.table_schema = 'public'
          and planned.table_name = 'projects'
          and planned.column_name = 'planned_start'
        where handover.table_schema = 'public'
          and handover.table_name = 'project_stages'
          and handover.column_name = 'handed_over_at'`
    ).then((result) => (result.rowCount ?? 0) > 0);
  }
  return ready;
}

export function resetProjectManagementSchemaCache(): void {
  ready = null;
}

export async function assertProjectManagementSchema(): Promise<void> {
  const ok = await isProjectManagementSchemaReady();
  if (!ok) {
    ready = null;
    throw failedDependency(
      'Project Management schema 018_project_management_core is not applied. Run npm run migrate:isolated --prefix server against the isolated database. Production was not migrated.'
    );
  }
}
