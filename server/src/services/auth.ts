import { writeAudit } from '../auth/audit.js';
import { consumeLoginAttempt, consumePasswordResetAttempt } from '../auth/rate-limit.js';
import {
  hashPassword,
  hashToken,
  looksLikeDemoPassword,
  randomToken,
  verifyPassword,
} from '../auth/password.js';
import {
  createSession,
  loadAuthUser,
  revokeAllSessions,
  revokeSession,
} from '../auth/session.js';
import { query } from '../db.js';
import { badRequest, forbidden, unauthorized } from '../errors.js';
import { loginRateKey } from '../http/client-ip.js';

const GENERIC = 'Invalid credentials';

export async function login(input: {
  username: string;
  password: string;
  ip?: string;
  userAgent?: string;
  requestId?: string;
}): Promise<{ token: string; user: Awaited<ReturnType<typeof loadAuthUser>> }> {
  const username = input.username.trim().toLowerCase();
  const rateKey = loginRateKey(input.ip, username);
  if (!consumeLoginAttempt(rateKey)) {
    await writeAudit({
      action: 'auth.login',
      module: 'auth',
      requestId: input.requestId,
      result: 'failure',
      failureReason: 'rate_limited',
    });
    throw unauthorized(GENERIC);
  }

  if (!username || !input.password || looksLikeDemoPassword(input.password)) {
    await writeAudit({
      action: 'auth.login',
      module: 'auth',
      requestId: input.requestId,
      result: 'failure',
      failureReason: 'rejected',
    });
    throw unauthorized(GENERIC);
  }

  const found = await query<{
    id: string;
    password_hash: string;
    is_active: boolean;
    login_enabled: boolean;
  }>(`select id, password_hash, is_active, login_enabled from public.users where lower(username) = $1`, [
    username,
  ]);
  const row = found.rows[0];
  if (!row || !verifyPassword(input.password, row.password_hash)) {
    await writeAudit({
      action: 'auth.login',
      module: 'auth',
      requestId: input.requestId,
      result: 'failure',
      failureReason: 'rejected',
    });
    throw unauthorized(GENERIC);
  }
  if (!row.is_active || !row.login_enabled) {
    await writeAudit({
      actorUserId: row.id,
      action: 'auth.login',
      module: 'auth',
      requestId: input.requestId,
      result: 'failure',
      failureReason: 'inactive_or_disabled',
    });
    throw unauthorized(GENERIC);
  }

  const session = await createSession(row.id, { ip: input.ip, userAgent: input.userAgent });
  await query(`update public.users set last_login_at = now() where id = $1`, [row.id]);
  const user = await loadAuthUser(session.token);
  await writeAudit({
    actorUserId: row.id,
    action: 'auth.login',
    module: 'auth',
    requestId: input.requestId,
    entityType: 'user',
    entityId: row.id,
    result: 'success',
  });
  return { token: session.token, user };
}

export async function logout(userId: string, sessionId: string, requestId?: string): Promise<void> {
  await revokeSession(sessionId);
  await writeAudit({
    actorUserId: userId,
    action: 'auth.logout',
    module: 'auth',
    requestId,
    entityType: 'session',
    entityId: sessionId,
  });
}

export async function changePassword(
  userId: string,
  currentPassword: string,
  nextPassword: string,
  requestId?: string
): Promise<void> {
  if (!nextPassword || nextPassword.length < 12 || looksLikeDemoPassword(nextPassword)) {
    throw badRequest('Password does not meet policy');
  }
  const row = await query<{ password_hash: string }>(
    `select password_hash from public.users where id = $1`,
    [userId]
  );
  if (!row.rows[0] || !verifyPassword(currentPassword, row.rows[0].password_hash)) {
    throw unauthorized(GENERIC);
  }
  await query(
    `update public.users
     set password_hash = $2, must_reset_password = false, login_enabled = true, updated_at = now()
     where id = $1`,
    [userId, hashPassword(nextPassword)]
  );
  await revokeAllSessions(userId);
  await writeAudit({
    actorUserId: userId,
    action: 'auth.password_change',
    module: 'auth',
    requestId,
    entityType: 'user',
    entityId: userId,
  });
}

export async function requestPasswordReset(username: string, requestId?: string, ip?: string): Promise<void> {
  if (!consumePasswordResetAttempt(ip || 'unknown')) {
    return;
  }
  const found = await query<{ id: string; is_active: boolean }>(
    `select id, is_active from public.users where lower(username) = $1`,
    [username.trim().toLowerCase()]
  );
  const row = found.rows[0];
  if (row?.is_active) {
    const token = randomToken(32);
    await query(
      `insert into public.password_resets (user_id, token_hash, expires_at)
       values ($1,$2, now() + interval '2 hours')`,
      [row.id, hashToken(token)]
    );
    await writeAudit({
      actorUserId: row.id,
      action: 'auth.password_reset_requested',
      module: 'auth',
      requestId,
      entityType: 'user',
      entityId: row.id,
    });
  }
}

export async function resetPassword(token: string, nextPassword: string, requestId?: string): Promise<void> {
  if (!nextPassword || nextPassword.length < 12 || looksLikeDemoPassword(nextPassword)) {
    throw badRequest('Password does not meet policy');
  }
  const found = await query<{ id: string; user_id: string }>(
    `select id, user_id from public.password_resets
     where token_hash = $1 and used_at is null and expires_at > now()`,
    [hashToken(token)]
  );
  const row = found.rows[0];
  if (!row) throw forbidden('Forbidden');
  await query(`update public.password_resets set used_at = now() where id = $1`, [row.id]);
  await query(
    `update public.users
     set password_hash = $2, login_enabled = true, must_reset_password = false, updated_at = now()
     where id = $1`,
    [row.user_id, hashPassword(nextPassword)]
  );
  await revokeAllSessions(row.user_id);
  await writeAudit({
    actorUserId: row.user_id,
    action: 'auth.password_reset',
    module: 'auth',
    requestId,
    entityType: 'user',
    entityId: row.user_id,
  });
}

export function publicUser(user: Awaited<ReturnType<typeof loadAuthUser>>) {
  return {
    id: user.id,
    username: user.username,
    arName: user.arName,
    enName: user.enName,
    email: user.email,
    phone: user.phone,
    departmentId: user.departmentId,
    isRoot: user.isRoot,
    mustResetPassword: user.mustResetPassword,
    roles: user.roles,
    permissions: user.effectivePermissions,
    scopes: user.scopes,
    lastLoginAt: user.lastLoginAt,
  };
}
