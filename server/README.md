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
npm run dev
```

The API listens on `http://localhost:4000`. Start the Next.js app separately with `npm run dev`.

- `GET /health` — no auth
- All `/api/*` routes require header `x-api-key`

Copy `.env.example` to `.env` and keep `DYAR_API_SECRET` in sync with `NEXT_PUBLIC_API_SECRET` on the Next.js app.
