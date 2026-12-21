import type { Request, Response } from 'express';
import { query, withTransaction } from '../db.js';
import { forbidden, unauthorized } from '../errors.js';
import { resolveEffectivePermissions } from './authorize.js';
import { hashToken, randomToken } from './password.js';
import type { AccessScope, AuthUser, ScopeType } from './types.js';

export const SESSION_COOKIE = 'dyar_sid';
const SESSION_HOURS = 12;

interface UserRow {
  id: string;
  username: string;
  ar_name: string;
  en_name: string;
  email: string | null;
  phone: string;
  department_id: string | null;
  is_active: boolean;
  is_root: boolean;
  login_enabled: boolean;
  must_reset_password: boolean;
  last_login_at: Date | string | null;
}

export function parseCookies(header?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const value = decodeURIComponent(part.slice(idx + 1).trim());
    if (key) out[key] = value;
  }
  return out;
}

export function readSessionToken(req: Request): string | null {
  const auth = req.header('authorization');
  if (auth?.toLowerCase().startsWith('bearer ')) {
    const token = auth.slice(7).trim();
    if (token) return token;
  }
  return parseCookies(req.header('cookie'))[SESSION_COOKIE] || null;
}

export function setSessionCookie(res: Response, token: string): void {
  const secure = process.env.NODE_ENV === 'production';
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_HOURS * 3600}`,
  ];
  if (secure) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(res: Response): void {
  const secure = process.env.NODE_ENV === 'production';
  const parts = [
    `${SESSION_COOKIE}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (secure) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

export async function createSession(
  userId: string,
  meta: { ip?: string; userAgent?: string }
): Promise<{ token: string; sessionId: string }> {
  const token = randomToken(32);
  const result = await query<{ id: string }>(
    `insert into public.user_sessions (user_id, token_hash, expires_at, ip, user_agent)
     values ($1,$2, now() + make_interval(hours => $3), $4, $5)
     returning id`,
    [userId, hashToken(token), SESSION_HOURS, meta.ip || null, meta.userAgent || null]
  );
  return { token, sessionId: result.rows[0].id };
}

export async function revokeSession(sessionId: string): Promise<void> {
  await query(`update public.user_sessions set revoked_at = now() where id = $1 and revoked_at is null`, [
    sessionId,
  ]);
}

export async function revokeAllSessions(userId: string): Promise<number> {
  const result = await query(
    `update public.user_sessions set revoked_at = now() where user_id = $1 and revoked_at is null`,
    [userId]
  );
  return result.rowCount ?? 0;
}

export async function loadAuthUser(token: string): Promise<AuthUser> {
  const hashed = hashToken(token);
  const session = await query<{
    id: string;
    user_id: string;
    expires_at: Date;
    revoked_at: Date | null;
  }>(
    `select id, user_id, expires_at, revoked_at
     from public.user_sessions
     where token_hash = $1`,
    [hashed]
  );
  const row = session.rows[0];
  if (!row || row.revoked_at) throw unauthorized('Authentication required');
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    throw unauthorized('Authentication required');
  }

  const userResult = await query<UserRow>(`select * from public.users where id = $1`, [row.user_id]);
  const user = userResult.rows[0];
  if (!user) throw unauthorized('Authentication required');
  if (!user.is_active) throw forbidden('Account is deactivated');

  await query(`update public.user_sessions set last_seen_at = now() where id = $1`, [row.id]);

  const roles = await query<{ id: string; code: string; ar_name: string; en_name: string }>(
    `select r.id, r.code, r.ar_name, r.en_name
     from public.user_roles ur
     join public.roles r on r.id = ur.role_id
     where ur.user_id = $1 and r.is_active = true`,
    [user.id]
  );
  const roleGrants = await query<{ code: string }>(
    `select distinct p.code
     from public.user_roles ur
     join public.role_permissions rp on rp.role_id = ur.role_id
     join public.permissions p on p.id = rp.permission_id
     join public.roles r on r.id = ur.role_id
     where ur.user_id = $1 and r.is_active = true`,
    [user.id]
  );
  const overrides = await query<{ code: string; effect: 'grant' | 'deny' }>(
    `select p.code, up.effect
     from public.user_permissions up
     join public.permissions p on p.id = up.permission_id
     where up.user_id = $1`,
    [user.id]
  );
  const scopes = await query<{ id: string; scope_type: ScopeType; resource_id: string | null }>(
    `select id, scope_type, resource_id from public.user_access_scopes where user_id = $1`,
    [user.id]
  );

  const grants = [
    ...roleGrants.rows.map((item) => item.code),
    ...overrides.rows.filter((item) => item.effect === 'grant').map((item) => item.code),
  ];
  const denials = overrides.rows.filter((item) => item.effect === 'deny').map((item) => item.code);

  return {
    id: user.id,
    username: user.username,
    arName: user.ar_name,
    enName: user.en_name,
    email: user.email,
    phone: user.phone,
    departmentId: user.department_id,
    isActive: user.is_active,
    isRoot: user.is_root,
    loginEnabled: user.login_enabled,
    mustResetPassword: user.must_reset_password,
    lastLoginAt: user.last_login_at ? new Date(user.last_login_at).toISOString() : null,
    roles: roles.rows.map((item) => ({
      id: item.id,
      code: item.code,
      arName: item.ar_name,
      enName: item.en_name,
    })),
    grants,
    denials,
    effectivePermissions: resolveEffectivePermissions(grants, denials),
    scopes: scopes.rows.map((item) => ({
      id: item.id,
      scopeType: item.scope_type,
      resourceId: item.resource_id,
    })),
    sessionId: row.id,
  };
}

export async function countActiveRoots(): Promise<number> {
  const result = await query<{ n: string }>(
    `select count(*)::text as n from public.users
     where is_root = true and is_active = true and is_synthetic = false`
  );
  return Number(result.rows[0]?.n || 0);
}

export async function withUserLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  return withTransaction(async () => fn());
}
