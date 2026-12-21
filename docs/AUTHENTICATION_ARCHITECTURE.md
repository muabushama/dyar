# Authentication architecture

## Decision

**Backend-managed sessions in PostgreSQL**, not Supabase Auth.

Reasons:

- Passwords already live as scrypt hashes on `app_accounts`. A second IdP would be a second password system (forbidden).
- The app uses a direct `pg` connection as `dyar_api`. Supabase Auth/RLS would not map to application users on that connection.
- Hostinger serves Next.js and the API on one origin, so httpOnly cookies work after deploy.

## Flow

1. `POST /api/auth/login` verifies username/password on `users`.
2. Demo password `Dyar@2026` is rejected unless `DYAR_ALLOW_DEMO_LOGIN=1`.
3. Inactive or `login_enabled=false` accounts fail with the same generic error as a bad password.
4. A random 32-byte token is stored as SHA-256 in `user_sessions`. The raw token is set as httpOnly `SameSite=Lax` cookie `dyar_sid` and returned once in JSON for the in-memory client.
5. Every protected request reloads the user and permissions from the database (no JWT permission cache). Revoking a role or deactivating an account takes effect on the next request.
6. `POST /api/auth/logout` revokes the current session.

## Bootstrap of the root administrator

- Mapped from existing `app_accounts` username `admin` / role `superadmin` when migrations run.
- Login stays disabled until a password reset token is consumed or `DYAR_BOOTSTRAP_ADMIN_PASSWORD` (min 12 chars) is set in the server environment (never committed).
- Last active root cannot be deleted or deactivated (trigger + application checks).
- No public admin registration endpoint.

## Legacy x-api-key

- Still accepted **only** for non-sensitive operational routes (`/api/state`, leads, IRs, …) so an undeployed Hostinger build is not the concern of this branch, and so old clients keep a documented compatibility hole.
- Backup, accounts, wipe, reset-demo, `/api/admin/*`, and `/api/auth/*` (except login/reset) require a real session. There is **no** API-key fallback when a session is missing or invalid on those routes.
- Remaining risk: anyone who has `NEXT_PUBLIC_API_SECRET` can still call legacy operational GET/POST until Hostinger runs this branch **and** those routes are locked to sessions. See [SECURITY.md](SECURITY.md).
