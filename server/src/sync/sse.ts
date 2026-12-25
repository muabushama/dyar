import type { AuthUser } from '../auth/types.js';
import { loadAuthUser } from '../auth/session.js';
import { filterChangeForUser } from './families.js';
import { subscribeSyncChange } from './bus.js';

/** One session revalidation per connection per minute, jittered to avoid a thundering herd. */
export const AUTH_REFRESH_MS = 60_000;
const AUTH_REFRESH_JITTER_MS = 15_000;
const HEARTBEAT_MS = 15_000;

export const SSE_HEADERS: Record<string, string> = {
  'Content-Type': 'text/event-stream; charset=utf-8',
  'Cache-Control': 'no-cache, no-transform',
  Connection: 'keep-alive',
  'X-Accel-Buffering': 'no',
};

export function formatSse(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export function startSseSession(
  user: AuthUser,
  token: string,
  send: (chunk: string) => void,
  close: () => void
): () => void {
  let current = user;
  let closed = false;

  send(formatSse('hello', { ok: true }));

  const stopBus = subscribeSyncChange((change) => {
    if (closed) return;
    const filtered = filterChangeForUser(current, change);
    if (filtered.families.length) {
      send(formatSse('change', { families: filtered.families, revision: change.revision, mutationId: change.revision }));
    }
  });

  const heartbeat = setInterval(() => {
    if (closed) return;
    send(': ping\n\n');
    send(formatSse('ping', { t: Date.now() }));
  }, HEARTBEAT_MS);

  const authTimer = setInterval(() => {
    void (async () => {
      if (closed) return;
      try {
        const next = await loadAuthUser(token);
        const prevPerms = current.effectivePermissions.slice().sort().join(',');
        const nextPerms = next.effectivePermissions.slice().sort().join(',');
        const prevScopes = JSON.stringify(current.scopes);
        const nextScopes = JSON.stringify(next.scopes);
        current = next;
        if (prevPerms !== nextPerms || prevScopes !== nextScopes) {
          send(formatSse('auth', { reason: 'permissions' }));
        }
      } catch {
        send(formatSse('auth', { reason: 'expired' }));
        cleanup();
        close();
      }
    })();
  }, AUTH_REFRESH_MS + Math.floor(Math.random() * AUTH_REFRESH_JITTER_MS));

  function cleanup(): void {
    if (closed) return;
    closed = true;
    stopBus();
    clearInterval(heartbeat);
    clearInterval(authTimer);
  }

  return cleanup;
}
