const ECHO_TTL_MS = 15_000;

export type MutationIds = Map<string, number>;

export function rememberMutationId(store: MutationIds, id: string | undefined, now = Date.now()): void {
  if (!id) return;
  pruneMutationIds(store, now);
  store.set(id, now);
}

export function pruneMutationIds(store: MutationIds, now = Date.now()): void {
  for (const [id, at] of store) {
    if (now - at > ECHO_TTL_MS) store.delete(id);
  }
}

/** Skip only the echo of our own mutation id — never a time window on a family. */
export function isOwnMutationEcho(store: MutationIds, mutationId: string | undefined, now = Date.now()): boolean {
  if (!mutationId) return false;
  pruneMutationIds(store, now);
  return store.has(mutationId);
}

export function newMutationId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `m${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function shouldCatchupWhileSseConnected(input: {
  sseConnected: boolean;
  lastSseAt: number;
  now: number;
  hidden: boolean;
  catchupWhileConnected: boolean;
  heartbeatStaleMs: number;
  force?: boolean;
}): boolean {
  if (input.hidden) return false;
  if (input.force) return true;
  if (!input.sseConnected) return true;
  if (input.catchupWhileConnected) return true;
  if (input.now - input.lastSseAt > input.heartbeatStaleMs) return true;
  return false;
}

export function sessionCacheIdentity(user: {
  id: string;
  permissions?: string[];
  scopes?: Array<{ scopeType: string; resourceId?: string | null }>;
}): string {
  const permissions = (user.permissions || []).slice().sort().join(',');
  const scopes = (user.scopes || [])
    .map((scope) => `${scope.scopeType}:${scope.resourceId || ''}`)
    .sort()
    .join('|');
  return `${user.id}:${permissions}:${scopes}`;
}

export function scopesChanged(
  previous: Array<{ scopeType: string; resourceId?: string | null }> | undefined,
  next: Array<{ scopeType: string; resourceId?: string | null }> | undefined
): boolean {
  return JSON.stringify(previous || []) !== JSON.stringify(next || []);
}
