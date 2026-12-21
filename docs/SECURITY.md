# Security

## Authorization boundary

| Layer | What it does |
| --- | --- |
| Express session + permission resolver | Real per-user authz for new APIs |
| `x-api-key` | Legacy operational compatibility only |
| Supabase RLS `deny_anon_authenticated` | Blocks Data API `anon`/`authenticated` |
| `dyar_api` Postgres role | DML on application tables; RLS still denies `anon`/`authenticated` |

RLS does **not** enforce per-application-user permissions because the backend uses a shared database role.

## Remaining risks

1. `NEXT_PUBLIC_API_SECRET` is a public machine key. Legacy `/api/state` and operational writes still accept it without a user session in this branch.
2. App currently connects as the Supabase `postgres` pooler user on `jhifebtucmakeugwophu`. Switch to `dyar_api` after a dedicated password is set.
3. Demo hashes remain on `app_accounts`. New login rejects the demo password by default.
4. Root invite token file, if generated, lives only under gitignored `backups/`.
5. In-memory Bearer token is XSS-sensitive; production same-origin httpOnly cookie is the durable session.

## Tests

`npm run test:auth --prefix server` covers permission deny-overrides, demo password detection, and audit redaction.
