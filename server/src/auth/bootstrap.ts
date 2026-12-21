import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { query } from '../db.js';
import { hashPassword, hashToken, LEGACY_DEMO_PASSWORD, randomToken, verifyPassword } from './password.js';

export async function mapLegacyAccounts(): Promise<{ mapped: number; rootInviteWritten: boolean }> {
  const accounts = await query<{
    id: string;
    username: string;
    password_hash: string;
    ar_name: string;
    en_name: string;
    email: string;
    phone: string;
    role: string;
    is_active: boolean;
  }>(`select id, username, password_hash, ar_name, en_name, email, phone, role, is_active from public.app_accounts`);

  let mapped = 0;
  for (const account of accounts.rows) {
    const existing = await query(`select id from public.users where app_account_id = $1 or username = $2`, [
      account.id,
      account.username,
    ]);
    if (existing.rowCount) {
      continue;
    }

    const demo = verifyPassword(LEGACY_DEMO_PASSWORD, account.password_hash);
    const isRoot = account.username === 'admin' || account.role === 'superadmin';
    const inserted = await query<{ id: string }>(
      `insert into public.users (
         app_account_id, username, email, password_hash, ar_name, en_name, phone,
         is_active, is_root, login_enabled, must_reset_password
       ) values ($1,$2,nullif($3,''),$4,$5,$6,$7,$8,$9,false,true)
       returning id`,
      [
        account.id,
        account.username,
        account.email,
        account.password_hash,
        account.ar_name,
        account.en_name,
        account.phone || '',
        account.is_active,
        isRoot,
      ]
    );
    const userId = inserted.rows[0].id;
    await query(
      `insert into public.user_roles (user_id, role_id)
       select $1, r.id from public.roles r where r.code = $2
       on conflict do nothing`,
      [userId, isRoot ? 'system_root' : account.role]
    );
    if (isRoot) {
      await query(
        `insert into public.user_roles (user_id, role_id)
         select $1, r.id from public.roles r where r.code = 'system_root'
         on conflict do nothing`,
        [userId]
      );
    }
    void demo;
    mapped += 1;
  }

  const roots = await query<{ id: string }>(
    `select id from public.users where is_root = true and is_active = true and is_synthetic = false order by created_at`
  );
  if (!roots.rowCount && accounts.rows.length) {
    const fallback = await query<{ id: string }>(`select id from public.users order by created_at limit 1`);
    if (fallback.rows[0]) {
      await query(`update public.users set is_root = true where id = $1`, [fallback.rows[0].id]);
    }
  }

  let rootInviteWritten = false;
  const bootstrapPassword = process.env.DYAR_BOOTSTRAP_ADMIN_PASSWORD;
  const root = await query<{ id: string; login_enabled: boolean }>(
    `select id, login_enabled from public.users
     where is_root = true and is_active = true and is_synthetic = false
     order by created_at limit 1`
  );
  if (root.rows[0] && bootstrapPassword && bootstrapPassword.length >= 12) {
    await query(
      `update public.users
       set password_hash = $2, login_enabled = true, must_reset_password = false, updated_at = now()
       where id = $1`,
      [root.rows[0].id, hashPassword(bootstrapPassword)]
    );
  } else if (root.rows[0] && !root.rows[0].login_enabled) {
    const token = randomToken(32);
    await query(
      `insert into public.password_resets (user_id, token_hash, expires_at)
       values ($1,$2, now() + interval '48 hours')`,
      [root.rows[0].id, hashToken(token)]
    );
    const dir = path.resolve('d:/PIXEL01/DYAR/zip/backups');
    await mkdir(dir, { recursive: true });
    await writeFile(
      path.join(dir, 'root-invite.txt'),
      `Use this one-time token with POST /api/auth/reset-password within 48 hours.\n`,
      'utf8'
    );
    await writeFile(path.join(dir, 'root-invite.token'), `${token}\n`, 'utf8');
    rootInviteWritten = true;
  }

  return { mapped, rootInviteWritten };
}
