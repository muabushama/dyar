# Isolated PostgreSQL (no Docker, no production)

This worktree uses a **loopback-only** PostgreSQL 17 cluster under `C:\Minee\Projects\dyar-local-postgres` (outside the repo). The EDB winget installer returned HTTP 403, so binaries came from `theseus-rs/postgresql-binaries`. Data, passwords, and the admin login file stay outside git.

Listen address is `127.0.0.1` only. Production URLs are never copied into this worktree.

To start the cluster after a reboot:

```powershell
$bin = "C:\Minee\Projects\dyar-local-postgres\pg\postgresql-17.12.0-x86_64-pc-windows-msvc\bin"
& "$bin\pg_ctl.exe" -D "C:\Minee\Projects\dyar-local-postgres\data" -l "C:\Minee\Projects\dyar-local-postgres\pg.log" -o "-p 5432 -h 127.0.0.1" start
```

## Install (Windows, administrator alternative)

1. Open an elevated PowerShell.
2. `winget install PostgreSQL.PostgreSQL.17 --accept-package-agreements --accept-source-agreements`
3. During setup, choose a **local** postgres password. Do not reuse production secrets.
4. Ensure `C:\Program Files\PostgreSQL\17\bin` is on PATH, then sign out/in.

## Create the isolated database (loopback only)

```powershell
$env:PGPASSWORD = '<local postgres password>'
psql -h 127.0.0.1 -U postgres -d postgres -c "CREATE USER dyar_runtime WITH LOGIN PASSWORD 'isolated_runtime_local';"
psql -h 127.0.0.1 -U postgres -d postgres -c "CREATE DATABASE dyar_isolated_test OWNER postgres;"
psql -h 127.0.0.1 -U postgres -d dyar_isolated_test -c "GRANT CONNECT ON DATABASE dyar_isolated_test TO dyar_runtime;"
```

Local isolated API uses `DYAR_ISOLATED_TEST_DATABASE=1` plus a loopback `DATABASE_RUNTIME_URL` as `dyar_runtime` (no project ref, no SSL). That path is fail-closed in `db.ts` and never calls `assertAuthorizedDatabaseUrl`. Do not copy production URLs into this worktree’s `server/.env`.

## Environment (never copy production URLs)

In a **separate** shell, not `server/.env` production values:

```
$env:DYAR_ISOLATED_TEST_DATABASE='1'
$env:DYAR_ISOLATED_MIGRATE_URL='postgresql://postgres:<local>@127.0.0.1:5432/dyar_isolated_test'
$env:DYAR_ISOLATED_TEST_DATABASE_URL='postgresql://dyar_runtime:isolated_runtime_local@127.0.0.1:5432/dyar_isolated_test'
$env:DYAR_FILE_STORAGE_DIR='C:/Minee/Projects/dyar-isolated-files'
$env:DYAR_FILE_MAX_BYTES='20971520'
```

Then:

```
npm run migrate:isolated --prefix server
```

That applies **000–011** only to `dyar_isolated_test`. Production `DATABASE_MIGRATION_URL` is refused by the isolated guard.

## Upgrade-from-010 check

On a second empty database you can stop after copying 000–010, record checksums, then apply 011. Do not use production for this.

Production project-identity checks in `assertAuthorizedDatabaseUrl` are unchanged. Isolated migrate uses a separate fail-closed loopback path.
