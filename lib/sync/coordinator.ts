import { cacheFamily, invalidateQueryCache, subscribeQueryCache } from '@/lib/query-cache';

const API_URL = process.env.NEXT_PUBLIC_API_URL || (process.env.NODE_ENV === 'production' ? '' : '');
import { expandFamilies, HEAVY_FAMILIES, isRegisteredFamily } from './registry';
import { createSyncOrigin, openSyncBroadcast, syncAudienceFromUserId } from './broadcast';

export type SyncConnectionState = 'idle' | 'connected' | 'reconnecting' | 'disconnected' | 'authExpired';

export type SyncApplyEvent = {
  families: string[];
  generation: number;
  source: 'local' | 'broadcast' | 'sse' | 'catchup';
};

type Listener = (event: SyncApplyEvent) => void;
type StatusListener = (state: SyncConnectionState) => void;

const applyListeners = new Set<Listener>();
const statusListeners = new Set<StatusListener>();
const recent = new Map<string, number>();
const DEDUPE_MS = 4_000;
const HEARTBEAT_STALE_MS = 45_000;
const POLL_VISIBLE_MS = 8_000;
const POLL_HIDDEN_MS = 45_000;
const POLL_WHEN_SSE_MS = 60_000;

let status: SyncConnectionState = 'idle';
let origin = createSyncOrigin();
let audience = '';
let sessionActive = false;
let source: ReturnType<typeof openSyncBroadcast> | null = null;
let eventSource: EventSource | null = null;
let pollTimer: number | null = null;
let reconnectTimer: number | null = null;
let lastSseAt = 0;
let backoffMs = 1_000;
let started = false;
let unsubscribeCache: (() => void) | null = null;
let lastLocalMutationAt = 0;

function emitStatus(): void {
  statusListeners.forEach((listener) => listener(status));
}

function setStatus(next: SyncConnectionState): void {
  if (status === next) return;
  status = next;
  emitStatus();
}

function dedupeKey(sourceName: string, families: string[], revision?: string): string {
  return `${sourceName}:${revision || ''}:${families.slice().sort().join(',')}`;
}

function seenRecently(key: string): boolean {
  const at = recent.get(key);
  const now = Date.now();
  for (const [item, time] of recent) {
    if (now - time > DEDUPE_MS) recent.delete(item);
  }
  if (at && now - at < DEDUPE_MS) return true;
  recent.set(key, now);
  return false;
}

function applyFamilies(families: string[], sourceName: SyncApplyEvent['source'], revision?: string, skipBroadcast = false): void {
  const expanded = expandFamilies(families.filter(Boolean));
  if (!expanded.length) return;
  const unknown = expanded.filter((family) => !isRegisteredFamily(family) && !family.startsWith('/api/'));
  const key = dedupeKey(sourceName, expanded, revision);
  if (seenRecently(key)) return;
  for (const family of expanded) {
    invalidateQueryCache(family);
  }
  applyListeners.forEach((listener) => listener({ families: expanded, generation: Date.now(), source: sourceName }));
  if (!skipBroadcast && sourceName === 'local') {
    source?.post({ kind: 'families', families: expanded, revision });
  }
  void unknown;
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

export function syncConnectionState(): SyncConnectionState {
  return status;
}

export function markLocalMutation(path: string): void {
  lastLocalMutationAt = Date.now();
  applyFamilies([cacheFamily(path)], 'local');
}

export function noteVisibleFamilies(_families: string[]): void {
  // Coordinator keeps a single poll; views opt in via useResourceSync.
}

function stopSse(): void {
  eventSource?.close();
  eventSource = null;
}

function sseUrl(): string {
  const path = '/api/sync/events';
  return `${API_URL || ''}${path}`;
}

function scheduleReconnect(): void {
  if (!sessionActive) return;
  if (reconnectTimer) window.clearTimeout(reconnectTimer);
  const jitter = Math.floor(Math.random() * 400);
  reconnectTimer = window.setTimeout(() => {
    reconnectTimer = null;
    openSse();
  }, backoffMs + jitter);
  backoffMs = Math.min(backoffMs * 2, 20_000);
  setStatus('reconnecting');
}

function openSse(): void {
  if (!sessionActive || typeof EventSource === 'undefined') return;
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
  });
  eventSource.addEventListener('ping', () => {
    lastSseAt = Date.now();
    if (status !== 'connected') setStatus('connected');
  });
  eventSource.addEventListener('change', (event) => {
    lastSseAt = Date.now();
    setStatus('connected');
    try {
      const payload = JSON.parse((event as MessageEvent).data) as { families?: string[]; revision?: string };
      if (Date.now() - lastLocalMutationAt < 1_200) return;
      applyFamilies(payload.families || [], 'sse', payload.revision);
    } catch {
      applyFamilies(['/api/state'], 'catchup');
    }
  });
  eventSource.addEventListener('auth', () => {
    setStatus('authExpired');
    applyFamilies(['/api/auth'], 'sse');
  });
  eventSource.onerror = () => {
    stopSse();
    if (sessionActive) scheduleReconnect();
    else setStatus('disconnected');
  };
}

async function conservativeCatchup(): Promise<void> {
  if (!sessionActive || document.visibilityState === 'hidden') return;
  try {
    const response = await fetch(`${API_URL || ''}/api/sync/revision`, { credentials: 'include' });
    if (response.status === 401 || response.status === 403) {
      setStatus('authExpired');
      applyFamilies(['/api/auth'], 'catchup');
      return;
    }
    if (!response.ok) return;
    const body = (await response.json()) as { conservative?: boolean; families?: string[] };
    if (body.families?.length) applyFamilies(body.families, 'catchup');
    else if (body.conservative && !eventSource) {
      applyListeners.forEach((listener) =>
        listener({ families: ['*catchup*'], generation: Date.now(), source: 'catchup' })
      );
    }
  } catch {
    if (!eventSource) setStatus('disconnected');
  }
}

function pollDelay(): number {
  if (document.visibilityState === 'hidden') return POLL_HIDDEN_MS;
  if (status === 'connected' && Date.now() - lastSseAt < HEARTBEAT_STALE_MS) return POLL_WHEN_SSE_MS;
  return POLL_VISIBLE_MS;
}

function armPoll(): void {
  if (pollTimer) window.clearTimeout(pollTimer);
  pollTimer = window.setTimeout(() => {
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
    void conservativeCatchup();
  }
}

export function startSyncCoordinator(userId: string | null): void {
  stopSyncCoordinator();
  if (!userId) return;
  sessionActive = true;
  origin = createSyncOrigin();
  audience = syncAudienceFromUserId(userId);
  source = openSyncBroadcast(audience, origin, (message) => {
    if (message.kind === 'logout' || message.kind === 'auth') {
      applyFamilies(['/api/auth'], 'broadcast');
      return;
    }
    applyFamilies(message.families || [], 'broadcast', message.revision, true);
  });
  unsubscribeCache = subscribeQueryCache((event) => {
    if (event.type === 'identity') {
      applyListeners.forEach((listener) => listener({ families: ['/api/auth'], generation: event.generation, source: 'local' }));
    }
  });
  started = true;
  openSse();
  armPoll();
  document.addEventListener('visibilitychange', onVisibility);
}

export function stopSyncCoordinator(): void {
  sessionActive = false;
  started = false;
  stopSse();
  source?.close();
  source = null;
  unsubscribeCache?.();
  unsubscribeCache = null;
  if (pollTimer) window.clearTimeout(pollTimer);
  pollTimer = null;
  if (reconnectTimer) window.clearTimeout(reconnectTimer);
  reconnectTimer = null;
  if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
  setStatus('idle');
}

export function broadcastLogout(): void {
  source?.post({ kind: 'logout' });
}

export function isHeavyFamily(family: string): boolean {
  return HEAVY_FAMILIES.has(family);
}

export function coordinatorStarted(): boolean {
  return started;
}
