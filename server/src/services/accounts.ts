import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { query, withTransaction } from '../db.js';
import { badRequest, notFound } from '../errors.js';
import type { AppAccount, ModuleId, RoleId } from '../types.js';

export interface AccountRow {
  code: string;
  username: string;
  password_hash: string;
  ar_name: string;
  en_name: string;
  email: string;
  phone: string;
  role: RoleId;
  modules: string[];
  initials_ar: string;
  initials_en: string;
  is_active: boolean;
  created_at: string | Date;
  updated_at?: string | Date;
}

const ROLE_MODULES: Record<RoleId, ModuleId[]> = {
  ceo: [
    'overview', 'sales', 'tech', 'qc', 'field', 'projects', 'portal', 'procurement',
    'warehouse', 'contractors', 'accounting', 'hr', 'reports', 'tasks', 'settings',
  ],
  superadmin: [
    'overview', 'sales', 'tech', 'qc', 'field', 'projects', 'portal', 'procurement',
    'warehouse', 'contractors', 'accounting', 'hr', 'reports', 'tasks', 'settings',
  ],
  sales_mgr: ['overview', 'sales', 'portal', 'tasks'],
  tech_mgr: ['overview', 'tech', 'tasks'],
  qc_mgr: ['overview', 'qc', 'field', 'contractors', 'tasks'],
  pm: ['overview', 'tech', 'qc', 'field', 'projects', 'procurement', 'warehouse', 'contractors', 'hr', 'tasks'],
  site_eng: ['overview', 'qc', 'field', 'projects', 'warehouse', 'tasks'],
  finance_mgr: ['overview', 'procurement', 'contractors', 'accounting', 'reports', 'tasks'],
};

const SEED_ACCOUNTS: Array<{
  username: string;
  arName: string;
  enName: string;
  role: RoleId;
  initialsAr: string;
  initialsEn: string;
  email: string;
}> = [
  { username: 'ceo', arName: 'م. محمد فوزي', enName: 'Eng. Mohamed Fawzy', role: 'ceo', initialsAr: 'م.ف', initialsEn: 'MF', email: 'ceo@dyar.eg' },
  { username: 'admin', arName: 'الحساب الرئيسي', enName: 'Main Account', role: 'superadmin', initialsAr: 'م.ف', initialsEn: 'MF', email: 'admin@dyar.eg' },
  { username: 'sales', arName: 'أ. سارة عارف', enName: 'Sara Aref', role: 'sales_mgr', initialsAr: 'س.ع', initialsEn: 'SA', email: 'sales@dyar.eg' },
  { username: 'tech', arName: 'م. تامر منصور', enName: 'Eng. Tamer Mansour', role: 'tech_mgr', initialsAr: 'ت.م', initialsEn: 'TM', email: 'tech@dyar.eg' },
  { username: 'qc', arName: 'م. علاء مجدي', enName: 'Eng. Alaa Magdy', role: 'qc_mgr', initialsAr: 'ع.م', initialsEn: 'AM', email: 'qc@dyar.eg' },
  { username: 'pm', arName: 'م. أحمد سليم', enName: 'Eng. Ahmed Selim', role: 'pm', initialsAr: 'أ.س', initialsEn: 'AS', email: 'pm@dyar.eg' },
  { username: 'site', arName: 'م. محمود خليفة', enName: 'Eng. Mahmoud Khalifa', role: 'site_eng', initialsAr: 'م.خ', initialsEn: 'MK', email: 'site@dyar.eg' },
  { username: 'finance', arName: 'أ. منى مراد', enName: 'Mona Mourad', role: 'finance_mgr', initialsAr: 'م.م', initialsEn: 'FM', email: 'finance@dyar.eg' },
];

export const DEMO_PASSWORD = 'Dyar@2026';

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const next = scryptSync(password, salt, 64);
  const prev = Buffer.from(hash, 'hex');
  if (next.length !== prev.length) return false;
  return timingSafeEqual(next, prev);
}

function mapAccount(row: AccountRow, includeHash = false): AppAccount & { passwordHash?: string } {
  const account: AppAccount & { passwordHash?: string } = {
    id: row.code,
    username: row.username,
    arName: row.ar_name,
    enName: row.en_name,
    email: row.email,
    phone: row.phone,
    role: row.role,
    modules: (row.modules || []) as ModuleId[],
    initialsAr: row.initials_ar,
    initialsEn: row.initials_en,
    isActive: row.is_active,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
  };
  if (includeHash) {
    account.passwordHash = row.password_hash;
  }
  return account;
}

export async function listAccounts(includeHash = false): Promise<Array<AppAccount & { passwordHash?: string }>> {
  const result = await query<AccountRow>('select * from public.app_accounts order by id asc');
  return result.rows.map((row) => mapAccount(row, includeHash));
}

export async function seedAccountsIfEmpty(): Promise<void> {
  const existing = await query<{ count: string }>('select count(*)::text as count from public.app_accounts');
  if (Number(existing.rows[0]?.count || 0) > 0) return;

  await withTransaction(async (client) => {
    for (const account of SEED_ACCOUNTS) {
      const codeResult = await client.query<{ next_display_code: string }>(
        'select public.next_display_code($1) as next_display_code',
        ['accounts']
      );
      const code = codeResult.rows[0]?.next_display_code;
      if (!code) throw badRequest('Failed to generate account code');
      await client.query(
        `insert into public.app_accounts (
          code, username, password_hash, ar_name, en_name, email, phone, role, modules, initials_ar, initials_en, is_active
        ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,true)`,
        [
          code,
          account.username,
          hashPassword(DEMO_PASSWORD),
          account.arName,
          account.enName,
          account.email,
          '',
          account.role,
          ROLE_MODULES[account.role],
          account.initialsAr,
          account.initialsEn,
        ]
      );
    }
  });
}

export interface CreateAccountInput {
  username: string;
  password: string;
  arName: string;
  enName: string;
  email?: string;
  phone?: string;
  role: RoleId;
  modules: ModuleId[];
  initialsAr?: string;
  initialsEn?: string;
}

export async function createAccount(input: CreateAccountInput): Promise<AppAccount[]> {
  const username = input.username.trim().toLowerCase();
  if (!username) throw badRequest('Username is required');
  if (!input.password || input.password.length < 6) {
    throw badRequest('Password must be at least 6 characters');
  }
  const modules = input.modules.length > 0 ? input.modules : ROLE_MODULES[input.role];

  await withTransaction(async (client) => {
    const taken = await client.query('select 1 from public.app_accounts where username = $1', [username]);
    if (taken.rowCount) {
      throw badRequest('Username already exists');
    }
    const codeResult = await client.query<{ next_display_code: string }>(
      'select public.next_display_code($1) as next_display_code',
      ['accounts']
    );
    const code = codeResult.rows[0]?.next_display_code;
    if (!code) throw badRequest('Failed to generate account code');
    await client.query(
      `insert into public.app_accounts (
        code, username, password_hash, ar_name, en_name, email, phone, role, modules, initials_ar, initials_en, is_active
      ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,true)`,
      [
        code,
        username,
        hashPassword(input.password),
        input.arName.trim(),
        input.enName.trim(),
        input.email?.trim() || '',
        input.phone?.trim() || '',
        input.role,
        modules,
        input.initialsAr?.trim() || input.arName.slice(0, 2),
        input.initialsEn?.trim() || input.enName.slice(0, 2).toUpperCase(),
      ]
    );
  });
  return listAccounts();
}

export async function updateAccount(
  code: string,
  input: Partial<CreateAccountInput> & { isActive?: boolean }
): Promise<AppAccount[]> {
  const current = await query<AccountRow>('select * from public.app_accounts where code = $1', [code]);
  const row = current.rows[0];
  if (!row) throw notFound('Account', code);

  const username = input.username ? input.username.trim().toLowerCase() : row.username;
  if (username !== row.username) {
    const taken = await query('select 1 from public.app_accounts where username = $1 and code <> $2', [
      username,
      code,
    ]);
    if (taken.rowCount) throw badRequest('Username already exists');
  }

  const passwordHash =
    input.password && input.password.length >= 6 ? hashPassword(input.password) : row.password_hash;

  await query(
    `update public.app_accounts set
      username = $2,
      password_hash = $3,
      ar_name = $4,
      en_name = $5,
      email = $6,
      phone = $7,
      role = $8,
      modules = $9,
      initials_ar = $10,
      initials_en = $11,
      is_active = $12
     where code = $1`,
    [
      code,
      username,
      passwordHash,
      input.arName?.trim() || row.ar_name,
      input.enName?.trim() || row.en_name,
      input.email !== undefined ? input.email.trim() : row.email,
      input.phone !== undefined ? input.phone.trim() : row.phone,
      input.role || row.role,
      input.modules && input.modules.length > 0 ? input.modules : row.modules,
      input.initialsAr?.trim() || row.initials_ar,
      input.initialsEn?.trim() || row.initials_en,
      input.isActive !== undefined ? input.isActive : row.is_active,
    ]
  );
  return listAccounts();
}

export async function deleteAccount(code: string): Promise<AppAccount[]> {
  const admins = await query<{ code: string; role: string }>(
    `select code, role from public.app_accounts where is_active = true and role in ('ceo','superadmin')`
  );
  const target = admins.rows.find((row) => row.code === code);
  if (target && admins.rows.length <= 1) {
    throw badRequest('Cannot delete the last administrator account');
  }
  const result = await query('delete from public.app_accounts where code = $1', [code]);
  if (!result.rowCount) throw notFound('Account', code);
  return listAccounts();
}

export async function replaceAccounts(
  accounts: Array<AppAccount & { passwordHash?: string; password?: string }>
): Promise<void> {
  await withTransaction(async (client) => {
    await client.query('delete from public.app_accounts');
    for (const account of accounts) {
      const hash = account.passwordHash || hashPassword(account.password || DEMO_PASSWORD);
      await client.query(
        `insert into public.app_accounts (
          code, username, password_hash, ar_name, en_name, email, phone, role, modules, initials_ar, initials_en, is_active
        ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [
          account.id,
          account.username.toLowerCase(),
          hash,
          account.arName,
          account.enName,
          account.email || '',
          account.phone || '',
          account.role,
          account.modules,
          account.initialsAr,
          account.initialsEn,
          account.isActive !== false,
        ]
      );
    }
  });
}
