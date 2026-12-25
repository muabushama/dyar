const CHANNEL = 'dyar-sync';

export type SyncBroadcastMessage = {
  kind: 'families' | 'logout' | 'auth';
  audience: string;
  origin: string;
  families?: string[];
  revision?: string;
};

export function syncAudienceFromUserId(userId: string): string {
  let hash = 0;
  for (let index = 0; index < userId.length; index += 1) {
    hash = (hash * 31 + userId.charCodeAt(index)) >>> 0;
  }
  return `a${hash.toString(16)}`;
}

export function createSyncOrigin(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `o${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export function openSyncBroadcast(
  audience: string,
  origin: string,
  onMessage: (message: SyncBroadcastMessage) => void
): { post: (message: Omit<SyncBroadcastMessage, 'audience' | 'origin'>) => void; close: () => void } {
  if (typeof BroadcastChannel === 'undefined') {
    return { post: () => undefined, close: () => undefined };
  }
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (event: MessageEvent<SyncBroadcastMessage>) => {
    const payload = event.data;
    if (!payload || payload.audience !== audience || payload.origin === origin) return;
    if ('token' in payload || 'sid' in payload || 'cookie' in payload) return;
    onMessage(payload);
  };
  return {
    post: (message) => {
      channel.postMessage({ ...message, audience, origin });
    },
    close: () => channel.close(),
  };
}
