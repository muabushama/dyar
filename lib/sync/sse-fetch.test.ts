import assert from 'node:assert/strict';
import { openStatusAwareSse } from './sse-fetch.ts';

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const original = globalThis.fetch;
  const cases: Array<{ status: number; expect: string }> = [
    { status: 204, expect: 'disabled' },
    { status: 401, expect: 'auth' },
    { status: 403, expect: 'forbidden' },
    { status: 429, expect: 'rateLimit' },
    { status: 503, expect: 'server' },
  ];
  for (const item of cases) {
    let kind = '';
    globalThis.fetch = (async () =>
      new Response(item.status === 204 ? null : 'denied', {
        status: item.status,
        headers: { 'Content-Type': item.status === 403 ? 'text/html' : 'application/json' },
      })) as typeof fetch;
    const abort = new AbortController();
    openStatusAwareSse(
      '/api/sync/events',
      {
        onHello: () => undefined,
        onEvent: () => undefined,
        onTerminal: (next) => {
          kind = next;
        },
        onDisconnect: () => undefined,
      },
      abort.signal
    );
    await delay(120);
    abort.abort();
    assert.equal(kind, item.expect, `status ${item.status}`);
  }
  let numericRetry: number | undefined;
  globalThis.fetch = (async () =>
    new Response(null, {
      status: 429,
      headers: { 'Retry-After': '7', 'Content-Type': 'application/json' },
    })) as typeof fetch;
  const abortNumeric = new AbortController();
  openStatusAwareSse(
    '/api/sync/events',
    {
      onHello: () => undefined,
      onEvent: () => undefined,
      onTerminal: (_kind, _status, retryAfterMs) => {
        numericRetry = retryAfterMs;
      },
      onDisconnect: () => undefined,
    },
    abortNumeric.signal
  );
  await delay(120);
  abortNumeric.abort();
  assert.equal(numericRetry, 7_000);

  let dateRetry: number | undefined;
  const httpDate = new Date(Date.now() + 9_000).toUTCString();
  globalThis.fetch = (async () =>
    new Response(null, {
      status: 429,
      headers: { 'Retry-After': httpDate, 'Content-Type': 'application/json' },
    })) as typeof fetch;
  const abortDate = new AbortController();
  openStatusAwareSse(
    '/api/sync/events',
    {
      onHello: () => undefined,
      onEvent: () => undefined,
      onTerminal: (_kind, _status, retryAfterMs) => {
        dateRetry = retryAfterMs;
      },
      onDisconnect: () => undefined,
    },
    abortDate.signal
  );
  await delay(120);
  abortDate.abort();
  assert.ok(dateRetry !== undefined && dateRetry >= 8_000 && dateRetry <= 9_000, 'HTTP-date Retry-After must be honored');

  globalThis.fetch = original;
  console.log('sse-fetch status tests passed');
}

void main();
