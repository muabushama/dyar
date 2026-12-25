# DYAR network and performance policy

This is the mandatory request policy for every current and future module.

Production availability, authorization, and bounded traffic take priority over aggressive real-time behavior.

## Kill switch

Remote SSE and automatic polling are **off by default**. Production must stay off until the owner authorizes a controlled pilot.

| Variable | Where | Values | Default | Rebuild required |
| --- | --- | --- | --- | --- |
| `NEXT_PUBLIC_DYAR_REMOTE_SYNC` | Next.js **build-time** env | `off` \| `poll` \| `sse` | `off` | **Yes.** Changing this requires `next build` and redeploy. An old bundle compiled with `sse` will still attempt a live connection. |
| `DYAR_REMOTE_SYNC` | Express / Hostinger **runtime** Node env | `off` \| `poll` \| `sse` | `off` | **No.** Restart Node after change. |

The effective client mode is the **more conservative** of the two. Either `off` disables remote EventSource/fetch-SSE and revision polling.

**Server kill switch vs old clients:** `GET /api/sync/events` returns **HTTP 204** and does **not** call `startSseSession` when the server mode is not `sse`. A fetch-based client inspects that status and stops reconnecting. Native `EventSource` cannot read 204/401/403/429; DYAR does not use it for production reconnect decisions.

`GET /api/sync/config` returns `{ remoteSync }`. Local mutation echo, URL navigation, refresh restoration, authorization, and Retry keep working when remote sync is off.

Do not add per-screen switches.

## Approved request triggers

A business-data GET is allowed only for:

1. First authorized entry to a visible page without a live cache entry.
2. Explicit employee Retry / refresh (including the “Refresh data” control after a connection gap).
3. A committed change to search, pagination, filters, or date range (search is debounced).
4. Opening a form that needs missing lookup data.
5. A successful mutation that affects that resource family.
6. A genuine authorized remote `change` event for a family the employee is **resource-scope eligible** to receive.
7. One bounded visible-family reconciliation after a **proven** connection gap (not on first hello, not on ping).
8. Required authentication validation (`GET /api/auth/me` once per session bootstrap).

Idle pages across **all implemented modules** must produce **zero** business-data GETs. SSE pings are transport heartbeats, not business GETs.

A GET is **not** allowed for: rerenders, callback identity changes, theme, language, hover, animation, dialogs that need no extra data, unrelated families, a previous GET completing or failing, SSE heartbeats, empty conservative revision responses, or family notifications that were withheld for scope.

## Synchronization

- At most one intended SSE stream per authenticated browser, opened with **fetch** so HTTP status is visible.
- Heartbeats (`ping`) update connection health only.
- Catch-up never globally invalidates the cache.
- `/api/sync/revision` is **not** a change detector and is not used as missed-event recovery.
- There is **no durable replay**. After a genuine disconnect/reconnect, visible authorized families are marked stale and reconciled **once**, or the UI shows **Refresh data**.
- Hidden documents do not poll. Visibility must not bypass reconnect budgets or open circuits.
- Inactive CRM tabs mark data stale and reload once when shown if a matching authorized event arrived.

### Resource-scope dispatch (fail closed)

Permission to read a family is not enough. The server sends a `change` only when it can **prove** the mutated resource is in the employee’s scopes (for example `all_resources`, CRM assignee match, or `selected_projects` containing the project id on the event).

CRM mutations attach **committed** assignee and resource ids from the persisted row (request-local context after the write). The client never supplies those ids for authorization. An `own_assigned` employee whose user id matches the committed assignee receives the event; a restricted employee who is not the assignee does not.

If eligibility still cannot be proven without an extra lookup (typical for department-only CRM rows), **the event is withheld**. That employee will not see a live toast of unauthorized activity. They pick up allowed rows on next authorized page load, Retry, or post-gap visible reconcile. This is an intentional limitation, not silent full-data catch-up.

Visibility returning to the tab must not override an existing `Retry-After` deadline (numeric seconds or HTTP-date), a scheduled backoff, a terminal SSE circuit, or an active connection. A stalled stream (no `ping`/`hello`/`change` for 45s) is aborted and reconnected under the same budgets. That watchdog does not poll business data.

Events carry families + mutation id only. They do not include sensitive record bodies.

### Process locality

The in-memory bus is **per Node process**. One HTTP listen port does **not** prove Hostinger runs a single worker. Cross-account live delivery is reliable only among SSE clients attached to the **same** process that handled the mutation. Multi-worker fan-out requires an owner-approved durable bus (`LISTEN/NOTIFY` or equivalent). Until verified in a Hostinger pilot, do not claim cross-worker realtime.

## Errors

| Status | Policy |
| --- | --- |
| 204 on `/api/sync/events` | Sync disabled. Stop reconnecting. |
| 401 | Expire the session once. Open SSE circuit. No auth retry loop. |
| 403 JSON | Circuit-open the resource family. Clear inaccessible UI data. No automatic retry. |
| 403 HTML / Hostinger deny | `HOST_BLOCK`. Circuit-open SSE and the resource. No automatic retry. |
| 429 | Honor `Retry-After` once, then bounded backoff. |
| 5xx / network | At most two GET retries with jitter. Then circuit-open. SSE reconnects with budget + jitter. |
| Mutations | Never automatically retried. |

Native EventSource `onerror` is **not** used as a status oracle.

## Session probe cost

Each live SSE connection revalidates the session about **once per 60–75 seconds** (`AUTH_REFRESH_MS` + jitter), not every 20 seconds. Cost scales as `connections × 1 query / ~60s`. Preserve revocation: a failed probe emits `auth` expired and closes the stream.

## Budgets

Defined in `lib/sync/policy.ts` `NETWORK_LIMITS`:

- Max concurrent business GETs: 8
- One in-flight GET per identity + normalized path
- Max GET retries: 2
- Min catch-up interval: 30s (poll mode only)
- Max SSE reconnects per minute: 3
- Analytics TTL: 120s

## Hostinger pilot (owner approval required)

Production env stays `off` / `off`.

Pilot:

1. Rebuild with `NEXT_PUBLIC_DYAR_REMOTE_SYNC=sse` **and** set runtime `DYAR_REMOTE_SYNC=sse`.
2. Confirm `GET /api/sync/events` is `200 text/event-stream` (not HTML 403/204).
3. Confirm idle business GETs remain 0 on every implemented module for 15 minutes.
4. Confirm two independent accounts on two devices; measure worker count / whether events cross processes.
5. Rollback: set **runtime** `DYAR_REMOTE_SYNC=off` and restart Node (stops SSE even if an old client was built with `sse`). Then rebuild with `NEXT_PUBLIC_DYAR_REMOTE_SYNC=off`.

Live eligible/ineligible assignee dispatch is `npm run test:assignee-dispatch`. It writes fixtures only after an explicit isolated-database authorization (`DYAR_ISOLATED_TEST_DATABASE=1` and `DYAR_ISOLATED_TEST_DATABASE_URL` to loopback `dyar_isolated_test`). `npm run test:cache` does not run it and must not be pointed at production.

## Diagnostics

In development, `[dyar-net]` logs path (no query string), status, cache/dedupe, duration, and circuit class. Production stays quiet. Never log tokens, cookies, or customer payloads.

## Future modules

Use `dyarRequest` / `crm-api` / `module-api`. Subscribe with `useResourceSync` for the **affected families only**. Do not add `setInterval` fetchers, hover prefetch, or a second cache.
