# DYAR API

Node.js (Express) backend for the DYAR construction ERP. Talks only to the **dyar** Supabase project (`jhifebtucmakeugwophu`). It does not connect to any other Supabase project. The retired project `scscsyshotnwjnunoswa` must not be used.

## Run

From the repo root:

```bash
npm run dev:api
```

Or:

```bash
cd server
npm install
npm run migrate
npm run dev
```

The API listens on `http://localhost:4000`. Start the Next.js app separately with `npm run dev`.

- `GET /health` — no auth
- `POST /api/auth/login` — session cookie + token
- All other `/api/*` routes require an authenticated session

Copy `.env.example` to `.env`. `npm run migrate` writes `DATABASE_RUNTIME_URL` for the `dyar_runtime` role. Never commit `.env`.
