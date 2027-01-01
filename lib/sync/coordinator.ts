import { cacheFamily, invalidateQueryCache } from '@/lib/query-cache';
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
import { NETWORK_LIMITS, remoteSyncMode, type RemoteSyncMode } from './policy';
import { openStatusAwareSse, type SseConnection, type SseTerminal } from './sse-fetch';
import { visibleFamiliesSnapshot } from './visible-families';

const API_URL = process.env.NEXT_PUBLIC_API_URL || (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:4000');

export type SyncConnectionState = 'idle' | 'connected' | 'reconnecting' | 'disconnected' | 'authExpired' | 'needsRefresh';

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

let status: SyncConnectionState = 'idle';
let origin = createSyncOrigin();
let audience = '';
let sessionActive = false;
let startedForUserId: string | null = null;
let source: ReturnType<typeof openSyncBroadcast> | null = null;
let sseConnection: SseConnection | null = null;
let sseAbort: AbortController | null = null;
let sawLiveConnection = false;
let interrupted = false;
let sseCircuitOpenUntil = 0;
let pollTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let coalesceTimer: ReturnType<typeof setTimeout> | null = null;
let lastSseAt = 0;
let backoffMs = 1_000;
let catchupWhileConnected = false;
let authHandler: AuthHandler | null = null;
let pendingFamilies = new Set<string>();
let pendingFresh = false;
let pendingSource: SyncApplyEvent['source'] = 'sse';
let coordinatorSessionKey = '';
let sseOpenAttempts = 0;
let reconnectWindowStart = 0;
let reconnectsInWindow = 0;
let lastCatchupAt = 0;
let catchupInflight = false;
let lastLocalBroadcast: { families: string[]; mutationId?: string } | null = null;
let resolvedMode: RemoteSyncMode = remoteSyncMode();
let authExpiredAt = 0;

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
  if (catchup && expanded.length === 0) {
    return;
  }
  for (const family of expanded) invalidateQueryCache(family);
  applyListeners.forEach((listener) =>
    listener({
      families: expanded,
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
  const filtered = families.filter((family) => family !== '*catchup*');
  if (!filtered.length) return;
  for (const family of filtered) pendingFamilies.add(family);
  if (options.fresh) pendingFresh = true;
  pendingSource = sourceName;
  if (!options.skipBroadcast && sourceName === 'local') {
    lastLocalBroadcast = { families: filtered, mutationId: options.mutationId };
    source?.post({ kind: 'families', families: filtered, revision: options.mutationId });
  }
  if (!coalesceTimer) {
    coalesceTimer = setTimeout(flushPending, NETWORK_LIMITS.coalesceMs);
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

let heartbeatWatchdog: ReturnType<typeof setInterval> | null = null;

function stopHeartbeatWatchdog(): void {
  if (heartbeatWatchdog) globalThis.clearInterval(heartbeatWatchdog);
  heartbeatWatchdog = null;
}

function armHeartbeatWatchdog(): void {
  stopHeartbeatWatchdog();
  heartbeatWatchdog = globalThis.setInterval(() => {
    if (!sessionActive || resolvedMode !== 'sse') return;
    if (!sseConnection && !sseAbort) return;
    if (Date.now() - lastSseAt <= HEARTBEAT_STALE_MS) return;
    interrupted = sawLiveConnection;
    stopSse();
    setStatus('reconnecting');
    scheduleReconnect();
  }, 15_000);
}

function stopSse(): void {
  stopHeartbeatWatchdog();
  sseAbort?.abort();
  sseAbort = null;
  sseConnection?.close();
  sseConnection = null;
}

function sseUrl(): string {
  return `${API_URL || ''}/api/sync/events`;
}

function canReconnect(): boolean {
  const now = Date.now();
  if (now - reconnectWindowStart > 60_000) {
    reconnectWindowStart = now;
    reconnectsInWindow = 0;
  }
  if (reconnectsInWindow >= NETWORK_LIMITS.maxReconnectsPerMinute) return false;
  reconnectsInWindow += 1;
  return true;
}

function hasActiveSseAttempt(): boolean {
  return Boolean(sseAbort || sseConnection);
}

function scheduleReconnect(delayMs?: number): void {
  if (!sessionActive || resolvedMode !== 'sse') return;
  if (Date.now() < sseCircuitOpenUntil) {
    setStatus('disconnected');
    return;
  }
  if (hasActiveSseAttempt()) return;
  if (reconnectTimer) return;
  if (!canReconnect()) {
    setStatus(interrupted ? 'needsRefresh' : 'disconnected');
    return;
  }
  const jitter = Math.floor(Math.random() * 400);
  reconnectTimer = globalThis.setTimeout(() => {
    reconnectTimer = null;
    openSse();
  }, delayMs !== undefined ? delayMs : backoffMs + jitter);
  backoffMs = Math.min(backoffMs * 2, 20_000);
  setStatus('reconnecting');
}

function reconcileVisibleAfterGap(): void {
  const visible = visibleFamiliesSnapshot();
  if (visible.length) {
    queueApply(visible, 'catchup', { fresh: true });
    return;
  }
  setStatus('needsRefresh');
}

function handleSseEvent(event: string, data: string): void {
  lastSseAt = Date.now();
  if (event === 'ping') {
    if (status !== 'connected') setStatus('connected');
    return;
  }
  if (event === 'hello') {
    backoffMs = 1_000;
    setStatus('connected');
    if (interrupted && sawLiveConnection) reconcileVisibleAfterGap();
    interrupted = false;
    sawLiveConnection = true;
    return;
  }
  if (event === 'change') {
    setStatus('connected');
    try {
      const payload = JSON.parse(data) as { families?: string[]; revision?: string; mutationId?: string };
      queueApply(payload.families || [], 'sse', { mutationId: payload.mutationId || payload.revision, fresh: true });
    } catch {
      reconcileVisibleAfterGap();
    }
    return;
  }
  if (event === 'auth') {
    let reason: 'expired' | 'permissions' | 'logout' = 'permissions';
    try {
      const payload = JSON.parse(data) as { reason?: string };
      if (payload.reason === 'expired') reason = 'expired';
    } catch {
      reason = 'permissions';
    }
    if (reason === 'expired') {
      authExpiredAt = Date.now();
      sseCircuitOpenUntil = Date.now() + 60_000;
      setStatus('authExpired');
      stopSse();
    }
    authHandler?.(reason);
  }
}

function handleSseTerminal(kind: SseTerminal, _status: number, retryAfterMs?: number): void {
  stopSse();
  if (!sessionActive) return;
  if (kind === 'disabled' || kind === 'forbidden') {
    sseCircuitOpenUntil = Date.now() + 15 * 60_000;
    setStatus('disconnected');
    return;
  }
  if (kind === 'auth') {
    authExpiredAt = Date.now();
    sseCircuitOpenUntil = Date.now() + 60_000;
    setStatus('authExpired');
    authHandler?.('expired');
    return;
  }
  if (kind === 'rateLimit') {
    interrupted = sawLiveConnection;
    scheduleReconnect(retryAfterMs || backoffMs);
    return;
  }
  interrupted = sawLiveConnection;
  scheduleReconnect();
}

function openSse(): void {
  if (!sessionActive || resolvedMode !== 'sse') return;
  if (Date.now() < sseCircuitOpenUntil) return;
  sseOpenAttempts += 1;
  stopSse();
  lastSseAt = Date.now();
  sseAbort = new AbortController();
  armHeartbeatWatchdog();
  sseConnection = openStatusAwareSse(
    sseUrl(),
    {
      onHello: () => {
        lastSseAt = Date.now();
        backoffMs = 1_000;
        setStatus('connected');
      },
      onEvent: handleSseEvent,
      onTerminal: handleSseTerminal,
      onDisconnect: () => {
        sseConnection = null;
        sseAbort = null;
        stopHeartbeatWatchdog();
        if (!sessionActive || resolvedMode !== 'sse') return;
        interrupted = sawLiveConnection;
        setStatus('reconnecting');
        scheduleReconnect();
      },
    },
    sseAbort.signal
  );
}

async function conservativeCatchup(options: { force?: boolean } = {}): Promise<void> {
  if (resolvedMode === 'off') return;
  const epoch = getSyncEpoch();
  if (!sessionActive) return;
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
  if (catchupInflight) return;
  const now = Date.now();
  if (!options.force && now - lastCatchupAt < NETWORK_LIMITS.minCatchupIntervalMs) return;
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
  catchupInflight = true;
  lastCatchupAt = now;
  try {
    const response = await fetch(`${API_URL || ''}/api/sync/revision`, {
      credentials: 'include',
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache' },
    });
    if (epoch !== getSyncEpoch() || !sessionActive) return;
    if (response.status === 401 || response.status === 403) {
      if (Date.now() - authExpiredAt < 15_000) return;
      authExpiredAt = Date.now();
      setStatus('authExpired');
      authHandler?.('expired');
      return;
    }
    if (!response.ok) return;
    const body = (await response.json()) as { conservative?: boolean; families?: string[] };
    if (epoch !== getSyncEpoch() || !sessionActive) return;
    if (body.families?.length) queueApply(body.families, 'catchup', { fresh: true });
  } catch {
    if (epoch !== getSyncEpoch()) return;
    if (!sseConnection) setStatus('disconnected');
  } finally {
    catchupInflight = false;
  }
}

function pollDelay(): number {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return NETWORK_LIMITS.pollHiddenMs;
  const live = status === 'connected' && Date.now() - lastSseAt < HEARTBEAT_STALE_MS;
  if (live && !catchupWhileConnected) return NETWORK_LIMITS.pollHiddenMs;
  return NETWORK_LIMITS.pollVisibleMs;
}

function armPoll(): void {
  if (resolvedMode !== 'poll') return;
  if (pollTimer) globalThis.clearTimeout(pollTimer);
  pollTimer = globalThis.setTimeout(() => {
    pollTimer = null;
    void conservativeCatchup().finally(() => {
      if (sessionActive && resolvedMode === 'poll') armPoll();
    });
  }, pollDelay());
}

function onVisibility(): void {
  if (!sessionActive) return;
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
  if (resolvedMode !== 'sse') return;
  if (status === 'authExpired') return;
  if (status === 'connected' && Date.now() - lastSseAt <= HEARTBEAT_STALE_MS) return;
  if (Date.now() < sseCircuitOpenUntil) return;
  if (reconnectTimer) return;
  if (hasActiveSseAttempt()) return;
  scheduleReconnect();
}

async function resolveRemoteMode(): Promise<void> {
  resolvedMode = remoteSyncMode();
  if (typeof fetch === 'undefined') return;
  try {
    const response = await fetch(`${API_URL || ''}/api/sync/config`, {
      credentials: 'include',
      cache: 'no-store',
      signal: AbortSignal.timeout(1500),
    });
    if (!response.ok) return;
    const body = (await response.json()) as { remoteSync?: string };
    const rank = { off: 0, poll: 1, sse: 2 } as const;
    const serverMode: RemoteSyncMode =
      body.remoteSync === 'sse' || body.remoteSync === 'poll' || body.remoteSync === 'off' ? body.remoteSync : 'off';
    const clientMode = remoteSyncMode();
    resolvedMode = rank[clientMode] <= rank[serverMode] ? clientMode : serverMode;
  } catch {
    resolvedMode = remoteSyncMode();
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
  void resolveRemoteMode().then(() => {
    if (!sessionActive) return;
    if (resolvedMode === 'sse') openSse();
    else if (resolvedMode === 'poll') {
      setStatus('disconnected');
      armPoll();
    }
  });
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
  if (pollTimer) globalThis.clearTimeout(pollTimer);
  pollTimer = null;
  if (reconnectTimer) globalThis.clearTimeout(reconnectTimer);
  reconnectTimer = null;
  if (coalesceTimer) clearTimeout(coalesceTimer);
  coalesceTimer = null;
  pendingFamilies = new Set();
  localMutationIds.clear();
  catchupInflight = false;
  sawLiveConnection = false;
  interrupted = false;
  sseCircuitOpenUntil = 0;
  reconnectsInWindow = 0;
  reconnectWindowStart = 0;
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
  const visible = visibleFamiliesSnapshot();
  if (visible.length) queueApply(visible, 'catchup', { fresh: true });
}

export function requestVisibleReconcile(): void {
  requestSyncCatchup();
  if (resolvedMode !== 'sse') return;
  if (status === 'connected' && Date.now() - lastSseAt <= HEARTBEAT_STALE_MS) return;
  if (Date.now() < sseCircuitOpenUntil) return;
  if (reconnectTimer) return;
  if (hasActiveSseAttempt()) return;
  scheduleReconnect();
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
  resolvedMode = 'poll';
  sessionActive = true;
  await conservativeCatchup({ force: true });
}

export function handleIncomingSyncMessageForTests(message: { kind?: string; families?: string[]; revision?: string }): void {
  if (message.kind === 'logout' || message.kind === 'auth') {
    authHandler?.(message.kind === 'logout' ? 'logout' : 'permissions');
    return;
  }
  queueApply(message.families || [], 'broadcast', { mutationId: message.revision, fresh: true, skipBroadcast: true });
}

export function queueCatchupForTests(): void {
  pendingFamilies.add('*catchup*');
  pendingFresh = true;
  pendingSource = 'catchup';
  flushPending();
}

export function resolvedSyncModeForTests(): RemoteSyncMode {
  return resolvedMode;
}

export function setResolvedSyncModeForTests(mode: RemoteSyncMode): void {
  resolvedMode = mode;
}

export function simulateVisibilityForTests(): void {
  onVisibility();
}

export function setSseCircuitUntilForTests(until: number): void {
  sseCircuitOpenUntil = until;
}

export function reconnectTimerArmedForTests(): boolean {
  return Boolean(reconnectTimer);
}

export function armReconnectBackoffForTests(delayMs: number): void {
  sessionActive = true;
  resolvedMode = 'sse';
  sseCircuitOpenUntil = 0;
  reconnectsInWindow = 0;
  sseAbort = null;
  sseConnection = null;
  if (reconnectTimer) {
    globalThis.clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  scheduleReconnect(delayMs);
}

export function handleSseTerminalForTests(kind: SseTerminal, statusCode: number, retryAfterMs?: number): void {
  sessionActive = true;
  resolvedMode = 'sse';
  handleSseTerminal(kind, statusCode, retryAfterMs);
}

export function tickHeartbeatWatchdogForTests(now = Date.now()): void {
  lastSseAt = now - HEARTBEAT_STALE_MS - 1;
  sessionActive = true;
  resolvedMode = 'sse';
  if (!sseAbort) sseAbort = new AbortController();
  interrupted = sawLiveConnection;
  stopSse();
  setStatus('reconnecting');
  scheduleReconnect();
}

export function sseCircuitOpenForTests(now = Date.now()): boolean {
  return now < sseCircuitOpenUntil;
}
