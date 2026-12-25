/**
 * Status-aware SSE. Native EventSource does not expose HTTP status onerror.
 * This uses the streaming GET itself (not a recurring preflight).
 */

export type SseTerminal = 'ok' | 'disabled' | 'auth' | 'forbidden' | 'rateLimit' | 'server' | 'network';

export type SseConnection = { close: () => void };

function classifyStatus(status: number, contentType: string | null): SseTerminal {
  if (status === 204) return 'disabled';
  if (status === 401) return 'auth';
  if (status === 429) return 'rateLimit';
  if (status === 403) {
    if ((contentType || '').includes('text/html')) return 'forbidden';
    return 'forbidden';
  }
  if (status >= 500) return 'server';
  return 'server';
}

function parseBlocks(buffer: string, onEvent: (event: string, data: string) => void): string {
  const parts = buffer.split('\n\n');
  const rest = parts.pop() || '';
  for (const block of parts) {
    let event = 'message';
    const dataLines: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
    }
    if (dataLines.length) onEvent(event, dataLines.join('\n'));
  }
  return rest;
}

export function openStatusAwareSse(
  url: string,
  handlers: {
    onHello: () => void;
    onEvent: (event: string, data: string) => void;
    onTerminal: (kind: SseTerminal, status: number, retryAfterMs?: number) => void;
    onDisconnect: () => void;
  },
  signal: AbortSignal
): SseConnection {
  let closed = false;
  const close = () => {
    closed = true;
  };

  void (async () => {
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
        headers: { Accept: 'text/event-stream', 'Cache-Control': 'no-cache' },
        signal,
      });
    } catch {
      if (!closed && !signal.aborted) handlers.onDisconnect();
      return;
    }
    if (closed || signal.aborted) return;
    if (response.status === 204 || !response.ok) {
      const retryRaw = response.headers.get('retry-after');
      const retryAfterMs = retryRaw && Number.isFinite(Number(retryRaw)) ? Number(retryRaw) * 1000 : undefined;
      handlers.onTerminal(classifyStatus(response.status, response.headers.get('content-type')), response.status, retryAfterMs);
      return;
    }
    const type = response.headers.get('content-type') || '';
    if (!type.includes('text/event-stream') || !response.body) {
      handlers.onTerminal(classifyStatus(response.status || 503, type), response.status || 503);
      return;
    }
    handlers.onHello();
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      while (!closed && !signal.aborted) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        buffer = parseBlocks(buffer, handlers.onEvent);
      }
    } catch {
      // aborted or network
    } finally {
      try {
        reader.releaseLock();
      } catch {
        // ignore
      }
      if (!closed && !signal.aborted) handlers.onDisconnect();
    }
  })();

  return { close };
}
