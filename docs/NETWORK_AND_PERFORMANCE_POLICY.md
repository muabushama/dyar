# DYAR network and performance policy

This is the mandatory request policy for every current and future module.

Production availability, authorization, and bounded traffic take priority over aggressive real-time behavior.

## Kill switch

Remote SSE and automatic polling are **off by default**.

| Variable | Where | Values | Default |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_DYAR_REMOTE_SYNC` | Next.js build / Hostinger frontend env | `off` \| `poll` \| `sse` | `off` |
| `DYAR_REMOTE_SYNC` | Express / Hostinger Node env | `off` \| `poll` \| `sse` | `off` |

The effective mode is the **more conservative** of the two. Either value of `off` disables remote EventSource and revision polling.

`GET /api/sync/config` returns the server mode. `GET /api/sync/events` returns `204` when the server mode is not `sse`.

Local mutation echo, URL navigation, refresh restoration, authorization, and the explicit Retry button keep working when remote sync is off.

Do not add per-screen switches.

## Approved request triggers

A business-data GET is allowed only for:

1. First authorized entry to a visible page without a live cache entry.
2. Explicit employee Retry / refresh.
3. A committed change to search, pagination, filters, or date range (search is debounced).
4. Opening a form that needs missing lookup data.
5. A successful mutation that affects that resource family.
6. A genuine authorized remote change for that family (SSE `change` with families, or a revision payload that lists families).
7. Required authentication validation (`GET /api/auth/me` once per session bootstrap).

A GET is **not** allowed for: rerenders, callback identity changes, theme, language, hover, animation, dialogs that need no extra data, unrelated families, a previous GET completing or failing, SSE heartbeats, or empty conservative revision responses.

## Cache

- One cache: `lib/query-cache.ts`, keyed by authorization identity.
- `skipCache` bypasses TTL, not in-flight deduplication, circuits, or cancellation.
- Lookups: 5 minutes. Overview: 60 seconds. Analytics: 120 seconds. Operational lists: 30 seconds.
- Do not persist business responses in `localStorage`.
- Global cache clear emits `clear`, never `identity`.
- `identity` is only `setQueryCacheIdentity` (login, logout, permission/scope change).

## Synchronization

- At most one intended SSE connection per authenticated browser.
- Heartbeats (`ping`) update connection health only.
- Catch-up never calls `invalidateQueryCache()` with no family.
- Empty `/api/sync/revision` `families` means **no refetch**. That endpoint is not a change detector.
- Hidden documents do not poll or catch up. Returning to the tab may run **one** revision check when remote mode is `poll` or `sse`.
- Inactive CRM tabs mark data stale and reload once when shown.

## Errors

| Status | Policy |
| --- | --- |
| 401 | Expire the session once. No auth retry loop. |
| 403 JSON | Circuit-open the resource family. Clear inaccessible UI data. No automatic retry. |
| 403 HTML / Hostinger deny page | `HOST_BLOCK`. Circuit-open. No automatic retry. |
| 429 | Honor `Retry-After`, then bounded backoff. |
| 5xx / network | At most two GET retries with jitter. Then circuit-open. |
| Mutations | Never automatically retried. |

Manual Retry calls `resetNetworkSafety()` then reloads the current session/module.

## Budgets

Defined in `lib/sync/policy.ts` `NETWORK_LIMITS`:

- Max concurrent business GETs: 8
- One in-flight GET per identity + normalized path
- Max GET retries: 2
- Min catch-up interval: 30s
- Max catch-up per minute: 2
- Max SSE reconnects per minute: 3
- Visible poll (when enabled): 60s
- Hidden poll (when enabled): 180s
- Analytics TTL: 120s

## Diagnostics

In development, `[dyar-net]` logs path (no query string), status, cache/dedupe, duration, and circuit class. Production stays quiet. Never log tokens, cookies, or customer payloads.

## Future modules

Use `dyarRequest` / `crm-api` / `module-api`. Subscribe with `useResourceSync` for the **affected families only**. Do not add `setInterval` fetchers, hover prefetch, or a second cache.
