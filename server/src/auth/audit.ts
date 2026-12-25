import { query } from '../db.js';

export interface AuditInput {
  actorUserId?: string | null;
  action: string;
  module?: string;
  entityType?: string;
  entityId?: string | null;
  requestId?: string;
  projectId?: string | null;
  warehouseId?: string | null;
  result?: 'success' | 'failure';
  failureReason?: string;
  redactedChanges?: Record<string, unknown> | null;
}

const REDACT_KEYS = /password|token|secret|hash|cookie|authorization|ssn/i;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** audit_events.project_id / warehouse_id are uuid. Numeric project ids must not be bound. */
export function auditUuid(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = String(value).trim();
  return UUID_RE.test(trimmed) ? trimmed : null;
}

export function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, nested]) => [
        key,
        REDACT_KEYS.test(key) ? '[redacted]' : redact(nested),
      ])
    );
  }
  return value;
}

export async function writeAudit(input: AuditInput): Promise<void> {
  await query(
    `insert into public.audit_events (
      actor_user_id, action, module, entity_type, entity_id, request_id,
      project_id, warehouse_id, result, failure_reason, redacted_changes
    ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb)`,
    [
      input.actorUserId ?? null,
      input.action,
      input.module ?? null,
      input.entityType ?? null,
      input.entityId ?? null,
      input.requestId ?? null,
      auditUuid(input.projectId),
      auditUuid(input.warehouseId),
      input.result ?? 'success',
      input.failureReason ?? null,
      JSON.stringify(redact(input.redactedChanges ?? null)),
    ]
  );
}
