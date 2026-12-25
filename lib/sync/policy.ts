export type RemoteSyncMode = 'off' | 'poll' | 'sse';

/** Deployment switch. Default off until Hostinger SSE is verified safe. */
export function remoteSyncMode(): RemoteSyncMode {
  const raw = String(process.env.NEXT_PUBLIC_DYAR_REMOTE_SYNC || 'off').trim().toLowerCase();
  if (raw === 'sse' || raw === 'poll') return raw;
  return 'off';
}

export const NETWORK_LIMITS = {
  maxConcurrentGets: 8,
  minCatchupIntervalMs: 30_000,
  maxCatchupPerMinute: 2,
  maxReconnectsPerMinute: 3,
  maxGetRetries: 2,
  analyticsMinRefreshMs: 120_000,
  pollVisibleMs: 60_000,
  pollHiddenMs: 180_000,
  circuitOpenMs: 60_000,
  coalesceMs: 50,
} as const;
