import { AsyncLocalStorage } from 'node:async_hooks';

export type CommittedSyncContext = {
  assigneeUserId?: string | null;
  projectId?: string | null;
  resourceId?: string | null;
};

const storage = new AsyncLocalStorage<CommittedSyncContext>();

export function bindRequestSyncContext(): void {
  storage.enterWith({});
}

/** Record identifiers from a committed row. Never call with client-supplied ids that were not persisted. */
export function noteCommittedSync(partial: CommittedSyncContext): void {
  const current = storage.getStore();
  if (!current) return;
  if (partial.assigneeUserId !== undefined) current.assigneeUserId = partial.assigneeUserId;
  if (partial.projectId !== undefined) current.projectId = partial.projectId;
  if (partial.resourceId !== undefined) current.resourceId = partial.resourceId;
}

export function readCommittedSync(): CommittedSyncContext {
  return { ...(storage.getStore() || {}) };
}
