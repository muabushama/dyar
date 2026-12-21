# Authentication architecture

## Decision

**Backend-managed sessions in PostgreSQL**, not Supabase Auth.

Reasons:

- Passwords already live as scrypt hashes on `app_accounts`. A second IdP would be a second password system (forbidden).
- The app uses a direct `pg` connection as `dyar_runtime`. Supabase Auth/RLS would not map to application users on that connection.
- Hostinger serves Next.js and the API on one origin, so httpOnly cookies work after deploy.

## Flow

1. `POST /api/auth/login` verifies username/password on `users`.
2. Demo password `Dyar@2026` is always rejected.
3. Inactive or `login_enabled=false` accounts fail with the same generic error as a bad password.
4. A random 32-byte token is stored as SHA-256 in `user_sessions`. The raw token is set as httpOnly `SameSite=Lax` cookie `dyar_sid` and returned once in JSON for local Bearer use.
5. Every protected request reloads the user and permissions from the database (no JWT permission cache). Revoking a role or deactivating an account takes effect on the next request.
6. `POST /api/auth/logout` revokes the current session.
7. `POST /api/auth/change-password` and `POST /api/auth/reset-password` revoke all of that user's sessions.
8. Expired or revoked sessions return 401.

## Bootstrap of the root administrator

- Mapped from existing `app_accounts` username `admin` / role `superadmin` when migrations run.
- If login is still disabled, bootstrap sets a password from `DYAR_BOOTSTRAP_ADMIN_PASSWORD` (min 12 chars, never the demo password) or generates one into gitignored `server/.env`.
- Last active non-synthetic root cannot be deleted or deactivated (trigger + application checks).
- No public admin registration endpoint.

## Protected surface

All `/api/*` routes except `/api/auth/login`, `/api/auth/forgot-password`, `/api/auth/reset-password`, and `/health` require a real session. There is no API-key compatibility path.
