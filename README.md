# DYAR — Construction & Finishing ERP

Bilingual Arabic/English ERP. Next.js UI + Express API + Supabase Postgres.

GitHub: https://github.com/muabushama/dyar

**Programmer spec:** [docs/SRS.md](docs/SRS.md) — requirements, screens, ERD, and every API request cycle.

**v0.2 upgrade (in progress on `feature/database-architecture-v02`):** [docs/IMPLEMENTATION_PROGRESS.md](docs/IMPLEMENTATION_PROGRESS.md). Authorized database is Supabase project `jhifebtucmakeugwophu`. Do not use `scscsyshotnwjnunoswa`.

## Local development

```bash
npm install
cp .env.example .env.local
cp server/.env.example server/.env
```

Fill `server/.env` with `DATABASE_URL` / `DATABASE_MIGRATION_URL`. Run `npm run migrate --prefix server` so it can write `DATABASE_RUNTIME_URL`. Do not put database passwords or API secrets in client-visible `NEXT_PUBLIC_*` variables.

```bash
npm run dev:api
npm run dev
```

- App: http://localhost:3000
- API: http://localhost:4000

## Hostinger (GitHub)

The repo is ready for Hostinger Node.js Git auto-deploy from branch `main`.

1. In hPanel open the website → **Node.js** → enable Node.js **20**.
2. Connect GitHub and select repository `muabushama/dyar`, branch `main`.
3. Application settings:
   - Framework: **Next.js**
   - Root directory: `.`
   - Build command: `npm run build`
   - Start command: `npm start`
   - Node version: **20**
4. Add environment variables **before** the first build (Hostinger bakes `NEXT_PUBLIC_*` at build time):

| Key | Value |
| --- | --- |
| `DATABASE_MIGRATION_URL` | Privileged migrator URI (postgres pooler user) |
| `DATABASE_RUNTIME_URL` | `dyar_runtime` pooler URI written by migrate |
| `DATABASE_URL` | Same as migration URL for bootstrap compatibility |
| `CORS_ORIGIN` | `https://YOUR-DOMAIN` |
| `DYAR_API_PORT` | `4000` |

Leave `NEXT_PUBLIC_API_URL` unset. In production the UI calls `/api` on the same domain; Next.js proxies it to the embedded API.

5. Deploy. Later pushes to `main` rebuild automatically.

Never put `.env` or `server/.env` in Git. Use the Hostinger environment panel only.
