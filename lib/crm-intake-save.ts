import { DyarApiError } from './dyar-api';

export type IntakeDraft = {
  key: string;
  id?: string;
  saved?: boolean;
  retryBlocked?: boolean;
  reconcileCandidates?: Array<{ id: string; label: string }>;
};

export type MutationReconcileResult =
  | { status: 'identified'; id: string }
  | { status: 'ambiguous'; candidates: Array<{ id: string; label: string }> }
  | { status: 'unresolved' };

export class MutationReconcileError extends Error {
  readonly kind: 'ambiguous' | 'unresolved';
  readonly candidates: Array<{ id: string; label: string }>;

  constructor(kind: 'ambiguous' | 'unresolved', candidates: Array<{ id: string; label: string }> = []) {
    super(kind === 'ambiguous' ? 'AMBIGUOUS_MUTATION' : 'UNRESOLVED_MUTATION');
    this.name = 'MutationReconcileError';
    this.kind = kind;
    this.candidates = candidates;
  }
}

function norm(value: string | null | undefined): string {
  return (value ?? '').trim();
}

export function isUncertainMutationError(error: unknown): boolean {
  if (error instanceof DyarApiError) {
    return error.status === 0 || error.status === 408 || error.status === 502 || error.status === 503 || error.status === 504;
  }
  return false;
}

/** Attach only when exactly one unknown record matches the full fingerprint. Never use first-match .find(). */
export function identifyUncertainMutation<T extends { id: string }>(
  records: T[],
  knownIds: Set<string>,
  matchesFingerprint: (record: T) => boolean,
  label: (record: T) => string
): MutationReconcileResult {
  const matches = records.filter((record) => !knownIds.has(record.id) && matchesFingerprint(record));
  if (matches.length === 1) {
    return { status: 'identified', id: matches[0].id };
  }
  if (matches.length > 1) {
    return { status: 'ambiguous', candidates: matches.map((record) => ({ id: record.id, label: label(record) })) };
  }
  return { status: 'unresolved' };
}

export function unitMutationFingerprint(
  unit: {
    address: string;
    unit_type: string;
    area_name?: string | null;
    area_m2?: string | null;
    finishing_status?: string | null;
    survey_notes?: string | null;
  },
  draft: { address: string; unitType: string; areaName?: string; areaM2?: string; finishingStatus?: string; notes?: string }
): boolean {
  return (
    norm(unit.address) === norm(draft.address) &&
    norm(unit.unit_type) === norm(draft.unitType) &&
    norm(unit.area_name) === norm(draft.areaName) &&
    norm(unit.area_m2) === norm(draft.areaM2) &&
    norm(unit.finishing_status) === norm(draft.finishingStatus) &&
    norm(unit.survey_notes) === norm(draft.notes)
  );
}

export function opportunityMutationFingerprint(
  lead: {
    customer_id: string | null;
    ar_loc: string;
    en_loc: string;
    area: string;
    ar_finish: string;
    en_finish: string;
    unit_id?: string | null;
    source?: string | null;
    campaign_id?: string | null;
    assigned_user_id?: string | null;
  },
  draft: {
    customerId: string;
    location: string;
    area: string;
    finishing: string;
    unitId?: string;
    source?: string;
    campaignId?: string;
    assignedUserId?: string;
  }
): boolean {
  const core =
    norm(lead.customer_id) === norm(draft.customerId) &&
    norm(lead.ar_loc) === norm(draft.location) &&
    norm(lead.en_loc) === norm(draft.location) &&
    norm(lead.area) === norm(draft.area) &&
    norm(lead.ar_finish) === norm(draft.finishing) &&
    norm(lead.en_finish) === norm(draft.finishing);
  if (!core) return false;
  if (norm(draft.unitId) && norm(lead.unit_id) !== norm(draft.unitId)) return false;
  if (norm(draft.source) && norm(lead.source) !== norm(draft.source)) return false;
  if (norm(draft.campaignId) && norm(lead.campaign_id) !== norm(draft.campaignId)) return false;
  if (norm(draft.assignedUserId) && norm(lead.assigned_user_id) !== norm(draft.assignedUserId)) return false;
  return true;
}

export async function saveDraftsSequentially<T extends IntakeDraft>(
  drafts: T[],
  create: (draft: T) => Promise<{ id: string }>,
  onSaved: (next: T[]) => void,
  reconcile?: (draft: T, knownIds: Set<string>) => Promise<MutationReconcileResult>,
  eligible?: (draft: T) => boolean
): Promise<T[]> {
  const next = drafts.map((item) => ({ ...item }));
  for (let index = 0; index < next.length; index += 1) {
    const draft = next[index];
    if (draft.saved && draft.id) continue;
    if (eligible && !eligible(draft)) continue;
    if (draft.retryBlocked && !draft.id) {
      onSaved(next.map((item) => ({ ...item })));
      throw new MutationReconcileError(draft.reconcileCandidates?.length ? 'ambiguous' : 'unresolved', draft.reconcileCandidates || []);
    }
    try {
      const created = await create(draft);
      next[index] = { ...draft, id: created.id, saved: true, retryBlocked: false, reconcileCandidates: [] };
      onSaved(next.map((item) => ({ ...item })));
    } catch (error) {
      if (error instanceof MutationReconcileError) throw error;
      if (reconcile && isUncertainMutationError(error)) {
        const knownIds = new Set(next.map((item) => item.id).filter(Boolean) as string[]);
        const recovered = await reconcile(draft, knownIds);
        if (recovered.status === 'identified') {
          next[index] = { ...draft, id: recovered.id, saved: true, retryBlocked: false, reconcileCandidates: [] };
          onSaved(next.map((item) => ({ ...item })));
          continue;
        }
        next[index] = {
          ...draft,
          retryBlocked: true,
          reconcileCandidates: recovered.status === 'ambiguous' ? recovered.candidates : [],
        };
        onSaved(next.map((item) => ({ ...item })));
        throw new MutationReconcileError(recovered.status, recovered.status === 'ambiguous' ? recovered.candidates : []);
      }
      onSaved(next.map((item) => ({ ...item })));
      throw error;
    }
  }
  return next;
}

export function followUpStarted(follow: { date: string; time: string; notes: string; assignedUserId?: string }): boolean {
  return Boolean(follow.date.trim() || follow.time.trim() || follow.notes.trim() || follow.assignedUserId?.trim());
}

export function followUpComplete(follow: { date: string; time: string; notes: string }): boolean {
  return Boolean(follow.date.trim() && follow.time.trim() && follow.notes.trim());
}

export function intakeFinishSummary(input: {
  reused: boolean;
  unitCount: number;
  opportunityCount: number;
  followSaved: boolean;
  existingCustomer: string;
  newCustomer: string;
  units: string;
  opportunities: string;
  followScheduled: string;
  noFollow: string;
}): string {
  return [
    input.reused ? input.existingCustomer : input.newCustomer,
    `${input.unitCount} ${input.units}`,
    `${input.opportunityCount} ${input.opportunities}`,
    input.followSaved ? input.followScheduled : input.noFollow,
  ].join(' · ');
}
