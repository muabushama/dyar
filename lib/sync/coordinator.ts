import { cacheFamily, invalidateQueryCache, subscribeQueryCache } from '@/lib/query-cache';
import { expandFamilies, HEAVY_FAMILIES } from './registry';
import { createSyncOrigin, openSyncBroadcast, syncAudienceFromUserId } from './broadcast';
import {
  isOwnMutationEcho,
  newMutationId,
  rememberMutationId,
  shouldCatchupWhileSseConnected,
  type MutationIds,
} from './correlation';
import { bumpSyncEpoch, getSyncEpoch } from './session-epoch';

const API_URL = process.env.NEXT_PUBLIC_API_URL || (process.env.NODE_ENV === 'production' ? '' : '');

export type SyncConnectionState = 'idle' | 'connected' | 'reconnecting' | 'disconnected' | 'authExpired';

export type SyncApplyEvent = {
  families: string[];
  generation: number;
  source: 'local' | 'broadcast' | 'sse' | 'catchup';
  fresh: boolean;
  mutationId?: string;
};

type Listener = (event: SyncApplyEvent) => void;
type StatusListener = (state: SyncConnectionState) => void;
type AuthHandler = (reason: 'expired' | 'permissions' | 'logout') => void;

const applyListeners = new Set<Listener>();
const statusListeners = new Set<StatusListener>();
const localMutationIds: MutationIds = new Map();
const HEARTBEAT_STALE_MS = 45_000;
const POLL_VISIBLE_MS = 8_000;
const POLL_HIDDEN_MS = 45_000;
const POLL_WHEN_SSE_MS = 60_000;
const COALESCE_MS = 40;

let status: SyncConnectionState = 'idle';
let origin = createSyncOrigin();
let audience = '';
let sessionActive = false;
let startedForUserId: string | null = null;
let source: ReturnType<typeof openSyncBroadcast> | null = null;
let eventSource: EventSource | null = null;
let pollTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let coalesceTimer: ReturnType<typeof setTimeout> | null = null;
let lastSseAt = 0;
let backoffMs = 1_000;
let unsubscribeCache: (() => void) | null = null;
let catchupWhileConnected = false;
let authHandler: AuthHandler | null = null;
let pendingFamilies = new Set<string>();
let pendingFresh = false;
let pendingSource: SyncApplyEvent['source'] = 'sse';
let coordinatorSessionKey = '';
let sseOpenAttempts = 0;
let lastLocalBroadcast: { families: string[]; mutationId?: string } | null = null;

function emitStatus(): void {
  statusListeners.forEach((listener) => listener(status));
}

function setStatus(next: SyncConnectionState): void {
  if (status === next) return;
  status = next;
  emitStatus();
}

function flushPending(): void {
  coalesceTimer = null;
  const families = [...pendingFamilies];
  const fresh = pendingFresh;
  const sourceName = pendingSource;
  pendingFamilies = new Set();
  pendingFresh = false;
  if (!families.length && !fresh) return;
  const catchup = families.includes('*catchup*');
  const expanded = expandFamilies(families.filter((family) => family !== '*catchup*'));
  if (catchup) invalidateQueryCache();
  else for (const family of expanded) invalidateQueryCache(family);
  applyListeners.forEach((listener) =>
    listener({
      families: catchup ? ['*catchup*', ...expanded] : expanded,
      generation: Date.now(),
      source: sourceName,
      fresh,
    })
  );
}

function queueApply(
  families: string[],
  sourceName: SyncApplyEvent['source'],
  options: { mutationId?: string; fresh?: boolean; skipBroadcast?: boolean } = {}
): void {
  const remote = sourceName === 'sse' || sourceName === 'broadcast';
  if (remote && isOwnMutationEcho(localMutationIds, options.mutationId)) return;
  if (options.mutationId) rememberMutationId(localMutationIds, options.mutationId);
  for (const family of families) pendingFamilies.add(family);
  if (options.fresh) pendingFresh = true;
  pendingSource = sourceName;
  if (!options.skipBroadcast && sourceName === 'local') {
    lastLocalBroadcast = { families, mutationId: options.mutationId };
    source?.post({ kind: 'families', families, revision: options.mutationId });
  }
  if (!coalesceTimer) {
    coalesceTimer = setTimeout(flushPending, COALESCE_MS);
  }
}

export function subscribeSyncApply(listener: Listener): () => void {
  applyListeners.add(listener);
  return () => applyListeners.delete(listener);
}

export function subscribeSyncStatus(listener: StatusListener): () => void {
  statusListeners.add(listener);
  listener(status);
  return () => statusListeners.delete(listener);
}

export function setSyncAuthHandler(handler: AuthHandler | null): void {
  authHandler = handler;
}

export function syncConnectionState(): SyncConnectionState {
  return status;
}

export function setSyncCatchupPolicy(next: boolean): void {
  catchupWhileConnected = next;
}

export function beginLocalMutation(): string {
  const mutationId = newMutationId();
  rememberMutationId(localMutationIds, mutationId);
  return mutationId;
}

export function markLocalMutation(path: string, mutationId?: string): string {
  const id = mutationId || newMutationId();
  queueApply([cacheFamily(path)], 'local', { mutationId: id, fresh: true });
  return id;
}

function stopSse(): void {
  eventSource?.close();
  eventSource = null;
}

function sseUrl(): string {
  return `${API_URL || ''}/api/sync/events`;
}

function scheduleReconnect(): void {
  if (!sessionActive) return;
  if (reconnectTimer) globalThis.clearTimeout(reconnectTimer);
  const jitter = Math.floor(Math.random() * 400);
  reconnectTimer = globalThis.setTimeout(() => {
    reconnectTimer = null;
    openSse();
  }, backoffMs + jitter);
  backoffMs = Math.min(backoffMs * 2, 20_000);
  setStatus('reconnecting');
}

function openSse(): void {
  if (!sessionActive) return;
  sseOpenAttempts += 1;
  if (typeof EventSource === 'undefined') return;
  stopSse();
  try {
    eventSource = new EventSource(sseUrl(), { withCredentials: true });
  } catch {
    scheduleReconnect();
    return;
  }
  eventSource.addEventListener('hello', () => {
    lastSseAt = Date.now();
    backoffMs = 1_000;
    setStatus('connected');
    void conservativeCatchup({ force: true });
  });
  eventSource.addEventListener('ping', () => {
    lastSseAt = Date.now();
    if (status !== 'connected') setStatus('connected');
  });
  eventSource.addEventListener('change', (event) => {
    lastSseAt = Date.now();
    setStatus('connected');
    try {
      const payload = JSON.parse((event as MessageEvent).data) as {
        families?: string[];
        revision?: string;
        mutationId?: string;
      };
      queueApply(payload.families || [], 'sse', { mutationId: payload.mutationId || payload.revision, fresh: true });
    } catch {
      queueApply(['*catchup*'], 'catchup', { fresh: true });
    }
  });
  eventSource.addEventListener('refresh', () => {
    lastSseAt = Date.now();
    queueApply(['*catchup*'], 'catchup', { fresh: true });
  });
  eventSource.addEventListener('auth', (event) => {
    let reason: 'expired' | 'permissions' | 'logout' = 'permissions';
    try {
      const payload = JSON.parse((event as MessageEvent).data) as { reason?: string };
      if (payload.reason === 'expired') reason = 'expired';
    } catch {
      reason = 'permissions';
    }
    if (reason === 'expired') {
      setStatus('authExpired');
      stopSse();
    }
    authHandler?.(reason);
  });
  eventSource.onerror = () => {
    stopSse();
    if (sessionActive) scheduleReconnect();
    else setStatus('disconnected');
  };
}

async function conservativeCatchup(options: { force?: boolean } = {}): Promise<void> {
  const epoch = getSyncEpoch();
  if (!sessionActive) return;
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
  const live = status === 'connected' && Date.now() - lastSseAt < HEARTBEAT_STALE_MS;
  if (
    !shouldCatchupWhileSseConnected({
      sseConnected: live,
      lastSseAt,
      now: Date.now(),
      hidden: false,
      catchupWhileConnected,
      heartbeatStaleMs: HEARTBEAT_STALE_MS,
      force: options.force,
    })
  ) {
    return;
  }
  try {
    const response = await fetch(`${API_URL || ''}/api/sync/revision`, {
      credentials: 'include',
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache' },
    });
    if (epoch !== getSyncEpoch() || !sessionActive) return;
    if (response.status === 401 || response.status === 403) {
      setStatus('authExpired');
      authHandler?.('expired');
      return;
    }
    if (!response.ok) return;
    const body = (await response.json()) as { conservative?: boolean; families?: string[] };
    if (epoch !== getSyncEpoch() || !sessionActive) return;
    if (body.families?.length) queueApply(body.families, 'catchup', { fresh: true });
    else queueApply(['*catchup*'], 'catchup', { fresh: true });
  } catch {
    if (epoch !== getSyncEpoch()) return;
    if (!eventSource) setStatus('disconnected');
  }
}

function pollDelay(): number {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return POLL_HIDDEN_MS;
  const live = status === 'connected' && Date.now() - lastSseAt < HEARTBEAT_STALE_MS;
  if (live && !catchupWhileConnected) return POLL_WHEN_SSE_MS;
  return POLL_VISIBLE_MS;
}

function armPoll(): void {
  if (pollTimer) globalThis.clearTimeout(pollTimer);
  pollTimer = globalThis.setTimeout(() => {
    pollTimer = null;
    void conservativeCatchup().finally(() => {
      if (sessionActive) armPoll();
    });
  }, pollDelay());
}

function onVisibility(): void {
  if (!sessionActive) return;
  if (document.visibilityState === 'visible') {
    if (status !== 'connected') openSse();
    void conservativeCatchup({ force: true });
  }
}

export function startSyncCoordinator(userId: string | null): void {
  if (userId && startedForUserId === userId && sessionActive) {
    return;
  }
  stopSyncCoordinator();
  if (!userId) return;
  sessionActive = true;
  startedForUserId = userId;
  coordinatorSessionKey = `${userId}:${bumpSyncEpoch()}`;
  origin = createSyncOrigin();
  audience = syncAudienceFromUserId(userId);
  source = openSyncBroadcast(audience, origin, (message) => {
    if (message.kind === 'logout' || message.kind === 'auth') {
      authHandler?.(message.kind === 'logout' ? 'logout' : 'permissions');
      return;
    }
    queueApply(message.families || [], 'broadcast', { mutationId: message.revision, fresh: true, skipBroadcast: true });
  });
  unsubscribeCache = subscribeQueryCache((event) => {
    if (event.type === 'identity') {
      bumpSyncEpoch();
      queueApply(['*catchup*', '/api/auth'], 'catchup', { fresh: true });
    }
  });
  openSse();
  armPoll();
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);
}

export function stopSyncCoordinator(): void {
  sessionActive = false;
  startedForUserId = null;
  coordinatorSessionKey = '';
  bumpSyncEpoch();
  stopSse();
  source?.close();
  source = null;
  unsubscribeCache?.();
  unsubscribeCache = null;
  if (pollTimer) globalThis.clearTimeout(pollTimer);
  pollTimer = null;
  if (reconnectTimer) globalThis.clearTimeout(reconnectTimer);
  reconnectTimer = null;
  if (coalesceTimer) clearTimeout(coalesceTimer);
  coalesceTimer = null;
  pendingFamilies = new Set();
  localMutationIds.clear();
  if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
  setStatus('idle');
}

export function broadcastLogout(): void {
  source?.post({ kind: 'logout' });
}

export function isHeavyFamily(family: string): boolean {
  return HEAVY_FAMILIES.has(family);
}

export function coordinatorStartedFor(): string | null {
  return startedForUserId;
}

export function coordinatorSession(): string {
  return coordinatorSessionKey;
}

export function requestSyncCatchup(): void {
  if (!sessionActive) return;
  queueApply(['*catchup*'], 'catchup', { fresh: true });
}

export function sseOpenAttemptsForTests(): number {
  return sseOpenAttempts;
}

export function applyRemoteSyncForTests(families: string[], mutationId?: string): void {
  queueApply(families, 'sse', { mutationId, fresh: true });
}

export function lastLocalBroadcastForTests(): { families: string[]; mutationId?: string } | null {
  return lastLocalBroadcast;
}

export async function runReconnectCatchupForTests(): Promise<void> {
  await conservativeCatchup({ force: true });
}

export function handleIncomingSyncMessageForTests(message: { kind?: string; families?: string[]; revision?: string }): void {
  if (message.kind === 'logout' || message.kind === 'auth') {
    authHandler?.(message.kind === 'logout' ? 'logout' : 'permissions');
    return;
  }
  queueApply(message.families || [], 'broadcast', { mutationId: message.revision, fresh: true, skipBroadcast: true });
}
