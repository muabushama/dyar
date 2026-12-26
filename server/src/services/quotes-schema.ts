import { query } from '../db.js';
import { failedDependency } from '../errors.js';

let ready: Promise<boolean> | null = null;

export async function isQuotesSchemaReady(): Promise<boolean> {
  if (!ready) {
    ready = query<{ ok: string }>(
      `select 1::text as ok from information_schema.tables
        where table_schema = 'public' and table_name = 'pricing_requests'`
    ).then((result) => (result.rowCount ?? 0) > 0);
  }
  return ready;
}

export function resetQuotesSchemaCache(): void {
  ready = null;
}

export async function assertQuotesSchema(): Promise<void> {
  const ok = await isQuotesSchemaReady();
  if (!ok) {
    ready = null;
    throw failedDependency(
      'Quotations & Contracts schema 012_quotations_contracts is not applied. Run npm run migrate:isolated --prefix server against the isolated database. Production was not migrated. Existing CRM and Technical Office modules remain available.'
    );
  }
}
