import { query } from '../db.js';
import { failedDependency } from '../errors.js';

let ready: Promise<boolean> | null = null;

export async function assertTechnicalOfficeSchema(): Promise<void> {
  if (!ready) {
    ready = query<{ ok: string }>(
      `select 1::text as ok from information_schema.columns
        where table_schema = 'public' and table_name = 'drawing_requests' and column_name = 'project_id'`
    ).then((result) => (result.rowCount ?? 0) > 0);
  }
  const ok = await ready;
  if (!ok) {
    ready = null;
    throw failedDependency(
      'Technical Office schema 011_technical_office is not applied. Run npm run migrate --prefix server against an authorized isolated database after owner approval. Production was not migrated.'
    );
  }
}
