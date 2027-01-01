import { writeAudit } from '../auth/audit.js';
import {
  CORE_VALUES,
  CORE_VALUES_VERSION,
  cairoBusinessDate,
  sameValueKeys,
} from '../core-values.js';
import { query } from '../db.js';
import { badRequest, failedDependency } from '../errors.js';

function isMissingRelation(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && (error as { code: string }).code === '42P01');
}

export type CoreValuesPayload = {
  required: boolean;
  businessDate: string;
  valuesVersion: string;
  acknowledgedAt: string | null;
  items: typeof CORE_VALUES;
};

export async function coreValuesPayload(userId: string, now = new Date()): Promise<CoreValuesPayload> {
  const businessDate = cairoBusinessDate(now);
  try {
    const found = await query<{ acknowledged_at: Date | string }>(
      `select acknowledged_at
       from public.core_values_acknowledgements
       where user_id = $1 and business_date = $2::date and values_version = $3
       limit 1`,
      [userId, businessDate, CORE_VALUES_VERSION]
    );
    const acknowledgedAt = found.rows[0]?.acknowledged_at
      ? new Date(found.rows[0].acknowledged_at).toISOString()
      : null;
    return {
      required: !acknowledgedAt,
      businessDate,
      valuesVersion: CORE_VALUES_VERSION,
      acknowledgedAt,
      items: CORE_VALUES,
    };
  } catch (error) {
    if (isMissingRelation(error)) {
      throw failedDependency('Core values acknowledgement is not configured. Run migrations.');
    }
    throw error;
  }
}

export async function acknowledgeCoreValues(
  userId: string,
  input: { keys: string[]; valuesVersion?: string },
  requestId?: string,
  now = new Date()
): Promise<CoreValuesPayload> {
  if (input.valuesVersion && input.valuesVersion !== CORE_VALUES_VERSION) {
    throw badRequest('Core values version is out of date. Refresh and try again.');
  }
  if (!sameValueKeys(input.keys || [])) {
    throw badRequest('All five official Core Values must be acknowledged.');
  }
  const businessDate = cairoBusinessDate(now);
  try {
    await query(
      `insert into public.core_values_acknowledgements (user_id, business_date, values_version)
       values ($1, $2::date, $3)
       on conflict (user_id, business_date, values_version) do nothing`,
      [userId, businessDate, CORE_VALUES_VERSION]
    );
  } catch (error) {
    if (isMissingRelation(error)) {
      throw failedDependency('Core values acknowledgement is not configured. Run migrations.');
    }
    throw error;
  }
  await writeAudit({
    actorUserId: userId,
    action: 'core_values.acknowledge',
    module: 'auth',
    entityType: 'core_values_acknowledgements',
    entityId: userId,
    requestId,
    result: 'success',
    redactedChanges: { businessDate, valuesVersion: CORE_VALUES_VERSION },
  });
  return coreValuesPayload(userId, now);
}
