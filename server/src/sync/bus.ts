import { familiesFromPath, resourceIdFromPath } from './families.js';
import type { SyncChange } from './families.js';
import { parseMutationId } from './mutation-id.js';
import { readCommittedSync, type CommittedSyncContext } from './context.js';

type Listener = (change: SyncChange) => void;

/** Process-wide bus so Next-bundled SSE and Express mutations share listeners. */
export const SYNC_BUS_KEY = Symbol.for('dyar.sync.bus');

function busListeners(): Set<Listener> {
  const globalState = globalThis as typeof globalThis & { [SYNC_BUS_KEY]?: Set<Listener> };
  if (!globalState[SYNC_BUS_KEY]) globalState[SYNC_BUS_KEY] = new Set();
  return globalState[SYNC_BUS_KEY];
}

export function publishSyncChange(change: SyncChange): void {
  busListeners().forEach((listener) => listener(change));
}

export function subscribeSyncChange(listener: Listener): () => void {
  const listeners = busListeners();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function publishFromHttpPath(
  path: string,
  status: number,
  method: string,
  mutationId?: string,
  committed: CommittedSyncContext = readCommittedSync()
): void {
  if (status >= 400) return;
  const verb = method.toUpperCase();
  if (verb === 'GET' || verb === 'HEAD' || verb === 'OPTIONS') return;
  if (!path.startsWith('/api/')) return;
  const pathId = resourceIdFromPath(path);
  const resourceId = committed.resourceId || pathId;
  const assigneeUserId = committed.assigneeUserId ?? null;
  publishSyncChange({
    families: familiesFromPath(path),
    revision: parseMutationId(mutationId) || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    visibility: assigneeUserId ? 'restricted' : 'all',
    resourceId,
    projectId: committed.projectId ?? (path.startsWith('/api/projects') ? resourceId : null),
    assigneeUserId,
  });
}
