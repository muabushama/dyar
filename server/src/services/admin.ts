import { writeAudit, redact } from '../auth/audit.js';
import { assertPermission } from '../auth/authorize.js';
import {
  assertCanRemoveOverride,
  assertDelegableCodes,
  assertDelegableRoles,
  assertDelegableScopes,
  assertNotLastRootLockout,
  assertNotProtectedRoot,
  assertNotSelfEscalation,
  canDelegatePermission,
} from '../auth/delegation.js';
import { hashPassword, hashToken, looksLikeDemoPassword, randomToken } from '../auth/password.js';
import { revokeAllSessions } from '../auth/session.js';
import type { AuthUser, ScopeType } from '../auth/types.js';
import { query, withTransaction } from '../db.js';
import { badRequest, forbidden, notFound } from '../errors.js';

function actor(user: AuthUser) {
  return user.id;
}

export async function listUsers(user: AuthUser, search = '') {
  assertPermission(user, 'users.read');
  const q = `%${search.trim()}%`;
  const result = await query(
    `select u.id, u.username, u.email, u.ar_name, u.en_name, u.phone, u.department_id,
            u.is_active, u.is_root, u.login_enabled, u.last_login_at, u.created_at,
            d.code as department_code, d.ar_name as dept_ar, d.en_name as dept_en,
            coalesce(
              (select json_agg(json_build_object('id', r.id, 'code', r.code, 'arName', r.ar_name, 'enName', r.en_name))
               from public.user_roles ur join public.roles r on r.id = ur.role_id
               where ur.user_id = u.id), '[]'::json
            ) as roles,
            coalesce(
              (select json_agg(json_build_object(
                'id', s.id, 'scopeType', s.scope_type, 'resourceId', s.resource_id
              ) order by s.scope_type)
               from public.user_access_scopes s where s.user_id = u.id), '[]'::json
            ) as scopes
     from public.users u
     left join public.departments d on d.id = u.department_id
     where u.is_synthetic = false
       and ($1 = '%%' or u.username ilike $1 or u.ar_name ilike $1 or u.en_name ilike $1 or coalesce(u.email,'') ilike $1)
     order by u.created_at`,
    [q]
  );
  return result.rows;
}

export async function createUser(
  actorUser: AuthUser,
  input: {
    username: string;
    arName: string;
    enName: string;
    email?: string;
    phone?: string;
    departmentId?: string | null;
    roleIds?: string[];
    isActive?: boolean;
  }
) {
  assertPermission(actorUser, 'users.create');
  await assertDelegableRoles(actorUser, input.roleIds || []);
  const username = input.username.trim().toLowerCase();
  if (!username || !input.arName.trim() || !input.enName.trim()) throw badRequest('Required fields missing');
  const taken = await query(`select 1 from public.users where username = $1`, [username]);
  if (taken.rowCount) throw badRequest('Username already exists');
  const placeholder = hashPassword(randomToken(24));
  const inserted = await query<{ id: string }>(
    `insert into public.users (
       username, email, password_hash, ar_name, en_name, phone, department_id,
       is_active, login_enabled, must_reset_password, created_by_user_id
     ) values ($1, nullif($2,''), $3, $4, $5, $6, $7, $8, false, true, $9)
     returning id`,
    [
      username,
      input.email || '',
      placeholder,
      input.arName.trim(),
      input.enName.trim(),
      input.phone || '',
      input.departmentId || null,
      input.isActive !== false,
      actorUser.id,
    ]
  );
  const id = inserted.rows[0].id;
  for (const roleId of input.roleIds || []) {
    await query(
      `insert into public.user_roles (user_id, role_id, created_by_user_id) values ($1,$2,$3) on conflict do nothing`,
      [id, roleId, actorUser.id]
    );
  }
  const token = randomToken(32);
  await query(
    `insert into public.password_resets (user_id, token_hash, expires_at, created_by_user_id)
     values ($1,$2, now() + interval '48 hours', $3)`,
    [id, hashToken(token), actorUser.id]
  );
  await writeAudit({
    actorUserId: actor(actorUser),
    action: 'users.create',
    module: 'users',
    entityType: 'user',
    entityId: id,
    redactedChanges: { username },
  });
  return { id, inviteCreated: true };
}

export async function updateUser(
  actorUser: AuthUser,
  userId: string,
  input: {
    arName?: string;
    enName?: string;
    email?: string;
    phone?: string;
    departmentId?: string | null;
    isActive?: boolean;
  }
) {
  assertPermission(actorUser, 'users.update');
  const current = await query(`select * from public.users where id = $1`, [userId]);
  if (!current.rows[0]) throw notFound('User', userId);
  await assertNotProtectedRoot(actorUser, userId, 'update');
  if (input.isActive === false) {
    await assertNotLastRootLockout(userId);
  }
  await query(
    `update public.users set
       ar_name = coalesce($2, ar_name),
       en_name = coalesce($3, en_name),
       email = coalesce($4, email),
       phone = coalesce($5, phone),
       department_id = coalesce($6, department_id),
       is_active = coalesce($7, is_active),
       updated_at = now(),
       updated_by_user_id = $8
     where id = $1`,
    [
      userId,
      input.arName,
      input.enName,
      input.email,
      input.phone,
      input.departmentId === undefined ? current.rows[0].department_id : input.departmentId,
      input.isActive,
      actorUser.id,
    ]
  );
  if (input.isActive === false) await revokeAllSessions(userId);
  await writeAudit({
    actorUserId: actorUser.id,
    action: 'users.update',
    module: 'users',
    entityType: 'user',
    entityId: userId,
    redactedChanges: { before: redact(current.rows[0]), after: input },
  });
}

export async function setUserRoles(actorUser: AuthUser, userId: string, roleIds: string[]) {
  assertPermission(actorUser, 'users.update');
  const target = await query<{ is_root: boolean }>(`select is_root from public.users where id = $1`, [userId]);
  if (!target.rows[0]) throw notFound('User', userId);
  await assertNotProtectedRoot(actorUser, userId, 'change roles for');
  assertNotSelfEscalation(actorUser, userId);
  await assertDelegableRoles(actorUser, roleIds);
  const rootRole = await query<{ id: string }>(`select id from public.roles where code = 'system_root'`);
  if (target.rows[0].is_root && rootRole.rows[0] && !roleIds.includes(rootRole.rows[0].id)) {
    await assertNotLastRootLockout(userId);
  }
  await withTransaction(async (client) => {
    await client.query(`delete from public.user_roles where user_id = $1`, [userId]);
    for (const roleId of roleIds) {
      await client.query(
        `insert into public.user_roles (user_id, role_id, created_by_user_id) values ($1,$2,$3)`,
        [userId, roleId, actorUser.id]
      );
    }
  });
  await writeAudit({
    actorUserId: actorUser.id,
    action: 'users.roles',
    module: 'users',
    entityType: 'user',
    entityId: userId,
    redactedChanges: { roleIds },
  });
}

export async function setUserPermissionOverride(
  actorUser: AuthUser,
  userId: string,
  permissionCode: string,
  effect: 'grant' | 'deny' | null
) {
  assertPermission(actorUser, 'permissions.manage');
  await assertNotProtectedRoot(actorUser, userId, 'change permissions for');
  assertNotSelfEscalation(actorUser, userId);
  if (effect === 'grant') assertDelegableCodes(actorUser, [permissionCode]);
  const perm = await query<{ id: string; }>(`select id from public.permissions where code = $1`, [permissionCode]);
  if (!perm.rows[0]) throw notFound('Permission', permissionCode);
  const previous = await query<{ effect: 'grant' | 'deny' }>(
    `select effect from public.user_permissions where user_id = $1 and permission_id = $2`,
    [userId, perm.rows[0].id]
  );
  if (effect === null) {
    assertCanRemoveOverride(actorUser, permissionCode, previous.rows[0]?.effect || null);
    await query(`delete from public.user_permissions where user_id = $1 and permission_id = $2`, [
      userId,
      perm.rows[0].id,
    ]);
  } else {
    await query(
      `insert into public.user_permissions (user_id, permission_id, effect, created_by_user_id)
       values ($1,$2,$3,$4)
       on conflict (user_id, permission_id) do update set effect = excluded.effect`,
      [userId, perm.rows[0].id, effect, actorUser.id]
    );
  }
  await writeAudit({
    actorUserId: actorUser.id,
    action: 'users.permission_override',
    module: 'permissions',
    entityType: 'user',
    entityId: userId,
    redactedChanges: { permissionCode, effect },
  });
}

export async function setUserScopes(
  actorUser: AuthUser,
  userId: string,
  scopes: Array<{ scopeType: ScopeType; resourceId?: string | null }>
) {
  assertPermission(actorUser, 'users.update');
  await assertNotProtectedRoot(actorUser, userId, 'change scopes for');
  assertNotSelfEscalation(actorUser, userId);
  await assertDelegableScopes(actorUser, scopes);
  await withTransaction(async (client) => {
    await client.query(`delete from public.user_access_scopes where user_id = $1`, [userId]);
    for (const scope of scopes) {
      await client.query(
        `insert into public.user_access_scopes (user_id, scope_type, resource_id, created_by_user_id)
         values ($1,$2,$3,$4)`,
        [userId, scope.scopeType, scope.resourceId || null, actorUser.id]
      );
    }
  });
  await writeAudit({
    actorUserId: actorUser.id,
    action: 'users.scopes',
    module: 'users',
    entityType: 'user',
    entityId: userId,
    redactedChanges: { scopes },
  });
}

export async function initiateReset(actorUser: AuthUser, userId: string) {
  assertPermission(actorUser, 'users.update');
  await assertNotProtectedRoot(actorUser, userId, 'reset the password of');
  const token = randomToken(32);
  await query(
    `insert into public.password_resets (user_id, token_hash, expires_at, created_by_user_id)
     values ($1,$2, now() + interval '48 hours', $3)`,
    [userId, hashToken(token), actorUser.id]
  );
  await writeAudit({
    actorUserId: actorUser.id,
    action: 'users.reset_password',
    module: 'users',
    entityType: 'user',
    entityId: userId,
  });
  return { created: true };
}

export async function listSessions(actorUser: AuthUser, userId: string) {
  assertPermission(actorUser, 'users.read');
  const result = await query(
    `select id, created_at, last_seen_at, expires_at, revoked_at, ip, user_agent
     from public.user_sessions where user_id = $1 order by created_at desc`,
    [userId]
  );
  return result.rows;
}

export async function revokeUserSession(actorUser: AuthUser, sessionId: string) {
  assertPermission(actorUser, 'users.update');
  await query(`update public.user_sessions set revoked_at = now() where id = $1 and revoked_at is null`, [
    sessionId,
  ]);
  await writeAudit({
    actorUserId: actorUser.id,
    action: 'users.revoke_session',
    module: 'users',
    entityType: 'session',
    entityId: sessionId,
  });
}

export async function listRoles(user: AuthUser) {
  assertPermission(user, 'roles.manage');
  const result = await query(
    `select r.*,
            (select count(*)::int from public.user_roles ur where ur.role_id = r.id) as user_count,
            coalesce((
              select json_agg(p.code order by p.code)
              from public.role_permissions rp
              join public.permissions p on p.id = rp.permission_id
              where rp.role_id = r.id
            ), '[]'::json) as permissions
     from public.roles r
     order by r.is_system desc, r.code`
  );
  return result.rows;
}

export async function createRole(
  actorUser: AuthUser,
  input: { code: string; arName: string; enName: string; description?: string; cloneFromId?: string }
) {
  assertPermission(actorUser, 'roles.manage');
  const code = input.code.trim().toLowerCase().replace(/\s+/g, '_');
  if (!code) throw badRequest('Role code is required');
  const inserted = await query<{ id: string }>(
    `insert into public.roles (code, ar_name, en_name, description, is_system)
     values ($1,$2,$3,$4,false) returning id`,
    [code, input.arName.trim(), input.enName.trim(), input.description || '']
  );
  const id = inserted.rows[0].id;
  if (input.cloneFromId) {
    const cloned = await query<{ code: string }>(
      `select p.code from public.role_permissions rp join public.permissions p on p.id = rp.permission_id where rp.role_id = $1`,
      [input.cloneFromId]
    );
    assertDelegableCodes(actorUser, cloned.rows.map((row) => row.code));
    await query(
      `insert into public.role_permissions (role_id, permission_id, created_by_user_id)
       select $1, permission_id, $3 from public.role_permissions where role_id = $2`,
      [id, input.cloneFromId, actorUser.id]
    );
  }
  await writeAudit({
    actorUserId: actorUser.id,
    action: 'roles.create',
    module: 'roles',
    entityType: 'role',
    entityId: id,
    redactedChanges: { code },
  });
  return { id };
}

export async function updateRole(
  actorUser: AuthUser,
  roleId: string,
  input: { arName?: string; enName?: string; description?: string; isActive?: boolean }
) {
  assertPermission(actorUser, 'roles.manage');
  const role = await query<{ is_system: boolean }>(`select is_system from public.roles where id = $1`, [roleId]);
  if (!role.rows[0]) throw notFound('Role', roleId);
  await query(
    `update public.roles set
       ar_name = coalesce($2, ar_name),
       en_name = coalesce($3, en_name),
       description = coalesce($4, description),
       is_active = coalesce($5, is_active),
       updated_at = now()
     where id = $1`,
    [roleId, input.arName, input.enName, input.description, input.isActive]
  );
  await writeAudit({
    actorUserId: actorUser.id,
    action: 'roles.update',
    module: 'roles',
    entityType: 'role',
    entityId: roleId,
    redactedChanges: input,
  });
}

export async function setRolePermissions(actorUser: AuthUser, roleId: string, codes: string[]) {
  assertPermission(actorUser, 'permissions.manage');
  const role = await query<{ code: string }>(`select code from public.roles where id = $1`, [roleId]);
  if (!role.rows[0]) throw notFound('Role', roleId);
  if (role.rows[0].code === 'system_root' && !actorUser.isRoot) {
    throw forbidden('Cannot modify protected root permissions');
  }
  assertDelegableCodes(actorUser, codes);
  if (actorUser.roles.some((item) => item.id === roleId) && !actorUser.isRoot) {
    const extra = codes.filter((code) => !canDelegatePermission(actorUser, code));
    if (extra.length) throw forbidden('Cannot increase your own privileges');
  }
  await withTransaction(async (client) => {
    await client.query(`delete from public.role_permissions where role_id = $1`, [roleId]);
    for (const code of codes) {
      await client.query(
        `insert into public.role_permissions (role_id, permission_id, created_by_user_id)
         select $1, p.id, $3 from public.permissions p where p.code = $2`,
        [roleId, code, actorUser.id]
      );
    }
  });
  await writeAudit({
    actorUserId: actorUser.id,
    action: 'roles.permissions',
    module: 'permissions',
    entityType: 'role',
    entityId: roleId,
    redactedChanges: { codes },
  });
}

export async function archiveRole(actorUser: AuthUser, roleId: string) {
  assertPermission(actorUser, 'roles.manage');
  const role = await query<{ is_system: boolean; code: string }>(
    `select is_system, code from public.roles where id = $1`,
    [roleId]
  );
  if (!role.rows[0]) throw notFound('Role', roleId);
  if (role.rows[0].is_system) throw badRequest('Cannot archive a system role');
  const assigned = await query(`select 1 from public.user_roles where role_id = $1 limit 1`, [roleId]);
  if (assigned.rowCount) throw badRequest('Role is assigned to users');
  await query(`update public.roles set is_active = false, updated_at = now() where id = $1`, [roleId]);
  await writeAudit({
    actorUserId: actorUser.id,
    action: 'roles.archive',
    module: 'roles',
    entityType: 'role',
    entityId: roleId,
  });
}

export async function listPermissions(user: AuthUser) {
  assertPermission(user, 'permissions.manage');
  const result = await query(
    `select id, code, module, action, ar_name, en_name, is_sensitive
     from public.permissions order by module, code`
  );
  return result.rows;
}

export async function listDepartments() {
  const result = await query(`select id, code, ar_name, en_name from public.departments order by code`);
  return result.rows;
}

export async function listAudit(user: AuthUser, limit = 100) {
  assertPermission(user, 'audit.read');
  const result = await query(
    `select a.id, a.action, a.module, a.entity_type, a.entity_id, a.result, a.failure_reason,
            a.occurred_at, a.redacted_changes, u.username as actor_username
     from public.audit_events a
     left join public.users u on u.id = a.actor_user_id
     order by a.occurred_at desc
     limit $1`,
    [Math.min(limit, 500)]
  );
  return result.rows;
}

export async function effectiveForUser(actorUser: AuthUser, userId: string) {
  assertPermission(actorUser, 'users.read');
  const grants = await query<{ code: string }>(
    `select distinct p.code
     from public.user_roles ur
     join public.role_permissions rp on rp.role_id = ur.role_id
     join public.permissions p on p.id = rp.permission_id
     where ur.user_id = $1`,
    [userId]
  );
  const overrides = await query<{ code: string; effect: string }>(
    `select p.code, up.effect
     from public.user_permissions up
     join public.permissions p on p.id = up.permission_id
     where up.user_id = $1`,
    [userId]
  );
  const inherited = grants.rows.map((row) => row.code);
  const deny = overrides.rows.filter((row) => row.effect === 'deny').map((row) => row.code);
  const extra = overrides.rows.filter((row) => row.effect === 'grant').map((row) => row.code);
  const effective = [...new Set([...inherited, ...extra])].filter((code) => !deny.includes(code)).sort();
  const scopes = await query<{ id: string; scopeType: string; resourceId: string | null }>(
    `select id, scope_type as "scopeType", resource_id as "resourceId"
     from public.user_access_scopes where user_id = $1 order by scope_type`,
    [userId]
  );
  return { inherited, grants: extra, denials: deny, effective, scopes: scopes.rows };
}

void looksLikeDemoPassword;
void hashPassword;
