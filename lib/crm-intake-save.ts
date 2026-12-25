import { DyarApiError } from './dyar-api';

export type IntakeDraft = {
  key: string;
  id?: string;
  saved?: boolean;
};

export function isUncertainMutationError(error: unknown): boolean {
  if (error instanceof DyarApiError) {
    return error.status === 0 || error.status === 408 || error.status === 502 || error.status === 503 || error.status === 504;
  }
  return false;
}

export async function saveDraftsSequentially<T extends IntakeDraft>(
  drafts: T[],
  create: (draft: T) => Promise<{ id: string }>,
  onSaved: (next: T[]) => void,
  reconcile?: (draft: T, knownIds: Set<string>) => Promise<string | null>,
  eligible?: (draft: T) => boolean
): Promise<T[]> {
  const next = drafts.map((item) => ({ ...item }));
  for (let index = 0; index < next.length; index += 1) {
    const draft = next[index];
    if (draft.saved && draft.id) continue;
    if (eligible && !eligible(draft)) continue;
    try {
      const created = await create(draft);
      next[index] = { ...draft, id: created.id, saved: true };
      onSaved(next.map((item) => ({ ...item })));
    } catch (error) {
      if (reconcile && isUncertainMutationError(error)) {
        const knownIds = new Set(next.map((item) => item.id).filter(Boolean) as string[]);
        const recoveredId = await reconcile(draft, knownIds);
        if (recoveredId) {
          next[index] = { ...draft, id: recoveredId, saved: true };
          onSaved(next.map((item) => ({ ...item })));
          continue;
        }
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
