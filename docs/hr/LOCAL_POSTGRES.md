# Local PostgreSQL for HR (no Docker, no production)

Independent cluster **outside the git worktree**: `D:\PIXEL01\DYAR\local-postgres`, listen `127.0.0.1:5433`.

The EDB service on `5432` is not used. Production Supabase (`jhifebtucmakeugwophu`) is refused by the loopback guards.

## Databases

| Name | Role |
| --- | --- |
| `dyar_hr_dev` | Local application (runtime `dyar_runtime`) |
| `dyar_isolated_test` | Isolated tests only |

Migrator is local `postgres`. Runtime is `dyar_runtime` (LOGIN, no `CREATE` on `public`).

## Setup

```powershell
npm run setup:local-postgres --prefix server
```

Writes gitignored `server/.env.local` (overrides `server/.env`) and `D:\PIXEL01\DYAR\local-postgres\admin-login.txt`. Passwords are not printed.

Start after reboot:

```powershell
& "C:\Program Files\PostgreSQL\18\bin\pg_ctl.exe" -D "D:\PIXEL01\DYAR\local-postgres\data" -l "D:\PIXEL01\DYAR\local-postgres\pg.log" -o "-p 5433 -h 127.0.0.1" start
```

Verify without production:

```powershell
npm run verify:local --prefix server
```

API: `npm run dev --prefix server` (port 4000) with `DYAR_ISOLATED_TEST_DATABASE=1` from `.env.local`.

## Guards

- Tests still require `DYAR_ISOLATED_TEST_DATABASE_URL` to name **`dyar_isolated_test`**.
- App runtime may name `dyar_hr_dev` or `dyar_isolated_test` on loopback.
- Isolated migrate never uses production `DATABASE_MIGRATION_URL` unless that URL itself is a loopback allowed name.
- Do not run `npm run verify:db --prefix server` for this work — that script probes production.

## After reboot

If `.env.local` already exists, re-run `setup:local-postgres` to start the cluster and re-apply pending additive migrations only.
