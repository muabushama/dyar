'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { dyarRequest } from '@/lib/dyar-api';
import { useDyar } from '@/lib/dyar-context';

type Tab = 'users' | 'roles' | 'matrix' | 'scopes' | 'audit';

interface AdminUser {
  id: string;
  username: string;
  ar_name: string;
  en_name: string;
  email: string | null;
  is_active: boolean;
  is_root: boolean;
  login_enabled: boolean;
  last_login_at: string | null;
  roles: Array<{ id: string; code: string; arName: string; enName: string }>;
}

interface AdminRole {
  id: string;
  code: string;
  ar_name: string;
  en_name: string;
  is_system: boolean;
  is_active: boolean;
  user_count: number;
  permissions: string[];
}

interface AdminPermission {
  id: string;
  code: string;
  module: string;
  action: string;
  ar_name: string;
  en_name: string;
  is_sensitive: boolean;
}

export function AdminScreen() {
  const { lang, showToast, session } = useDyar();
  const [tab, setTab] = useState<Tab>('users');
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [roles, setRoles] = useState<AdminRole[]>([]);
  const [permissions, setPermissions] = useState<AdminPermission[]>([]);
  const [audit, setAudit] = useState<Array<Record<string, unknown>>>([]);
  const [search, setSearch] = useState('');
  const [selectedRole, setSelectedRole] = useState<string | null>(null);
  const [draftCodes, setDraftCodes] = useState<string[]>([]);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);

  const can = useCallback(
    (code: string) => Boolean(session?.permissions.includes(code) || session?.isRoot),
    [session]
  );

  const load = useCallback(async () => {
    try {
      if (can('users.read')) {
        setUsers(await dyarRequest<AdminUser[]>(`/api/admin/users?search=${encodeURIComponent(search)}`));
      }
      if (can('roles.manage') || can('permissions.manage')) {
        setRoles(await dyarRequest<AdminRole[]>('/api/admin/roles'));
        setPermissions(await dyarRequest<AdminPermission[]>('/api/admin/permissions'));
      }
      if (can('audit.read')) {
        setAudit(await dyarRequest<Array<Record<string, unknown>>>('/api/admin/audit'));
      }
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Error');
    }
  }, [can, search, showToast]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        if (can('users.read')) {
          const nextUsers = await dyarRequest<AdminUser[]>(`/api/admin/users?search=${encodeURIComponent(search)}`);
          if (!cancelled) setUsers(nextUsers);
        }
        if (can('roles.manage') || can('permissions.manage')) {
          const nextRoles = await dyarRequest<AdminRole[]>('/api/admin/roles');
          const nextPermissions = await dyarRequest<AdminPermission[]>('/api/admin/permissions');
          if (!cancelled) {
            setRoles(nextRoles);
            setPermissions(nextPermissions);
          }
        }
        if (can('audit.read')) {
          const nextAudit = await dyarRequest<Array<Record<string, unknown>>>('/api/admin/audit');
          if (!cancelled) setAudit(nextAudit);
        }
      } catch (error) {
        if (!cancelled) showToast(error instanceof Error ? error.message : 'Error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [can, search, showToast]);

  const grouped = useMemo(() => {
    const map = new Map<string, AdminPermission[]>();
    for (const item of permissions) {
      const list = map.get(item.module) || [];
      list.push(item);
      map.set(item.module, list);
    }
    return [...map.entries()];
  }, [permissions]);

  const selectRole = (role: AdminRole) => {
    setSelectedRole(role.id);
    setDraftCodes(role.permissions || []);
    setDirty(false);
  };

  const toggleCode = (code: string) => {
    setDraftCodes((current) =>
      current.includes(code) ? current.filter((item) => item !== code) : [...current, code]
    );
    setDirty(true);
  };

  const saveRolePermissions = async () => {
    if (!selectedRole) return;
    if (draftCodes.some((code) => permissions.find((item) => item.code === code)?.is_sensitive)) {
      const ok = window.confirm(
        lang === 'ar' ? 'تأكيد تغيير صلاحيات حساسة؟' : 'Confirm sensitive permission changes?'
      );
      if (!ok) return;
    }
    setBusy(true);
    try {
      await dyarRequest(`/api/admin/roles/${selectedRole}/permissions`, {
        method: 'PUT',
        body: JSON.stringify({ codes: draftCodes }),
      });
      showToast(lang === 'ar' ? 'تم حفظ صلاحيات الدور' : 'Role permissions saved');
      setDirty(false);
      await load();
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Error');
    } finally {
      setBusy(false);
    }
  };

  const tabs: Array<{ id: Tab; ar: string; en: string; show: boolean }> = [
    { id: 'users', ar: 'المستخدمون', en: 'Users', show: can('users.read') },
    { id: 'roles', ar: 'الأدوار', en: 'Roles', show: can('roles.manage') },
    { id: 'matrix', ar: 'مصفوفة الصلاحيات', en: 'Permissions matrix', show: can('permissions.manage') },
    { id: 'scopes', ar: 'نطاقات الوصول', en: 'Access scopes', show: can('users.update') },
    { id: 'audit', ar: 'التدقيق', en: 'Audit', show: can('audit.read') },
  ];

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="font-headline text-headline-lg text-primary">
          {lang === 'ar' ? 'المستخدمون والصلاحيات' : 'Users & Permissions'}
        </h1>
        <p className="font-body text-body-md text-on-surface-variant">
          {lang === 'ar'
            ? 'الصلاحيات تُفرض على الخادم. هذه الواجهة للعرض والإدارة فقط.'
            : 'Authorization is enforced on the server. This UI is administration only.'}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {tabs.filter((item) => item.show).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`px-3 py-1.5 rounded font-label text-label-sm ${
              tab === item.id ? 'bg-primary text-on-primary' : 'bg-surface-container text-on-surface'
            }`}
          >
            {lang === 'ar' ? item.ar : item.en}
          </button>
        ))}
      </div>

      {tab === 'users' && (
        <section className="bg-surface border border-outline-variant rounded-md p-4 flex flex-col gap-3">
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={lang === 'ar' ? 'بحث' : 'Search'}
            className="px-3 py-2 rounded border border-outline-variant bg-surface-container-low"
          />
          {users.map((user) => (
            <div key={user.id} className="p-3 rounded border border-outline-variant flex flex-col gap-1">
              <div className="flex justify-between gap-3">
                <strong className="font-label text-label-lg">{lang === 'ar' ? user.ar_name : user.en_name}</strong>
                <span className="font-mono text-mono-sm">{user.username}</span>
              </div>
              <p className="font-body text-body-sm text-on-surface-variant">
                {(user.roles || []).map((role) => (lang === 'ar' ? role.arName : role.enName)).join(' · ') || '—'}
              </p>
              <p className="font-label text-label-sm">
                {user.is_active ? (lang === 'ar' ? 'نشط' : 'Active') : lang === 'ar' ? 'موقوف' : 'Inactive'}
                {user.is_root ? ` · ${lang === 'ar' ? 'جذري' : 'root'}` : ''}
                {user.login_enabled ? '' : ` · ${lang === 'ar' ? 'الدخول غير مفعّل' : 'login disabled'}`}
              </p>
            </div>
          ))}
        </section>
      )}

      {tab === 'roles' && (
        <section className="bg-surface border border-outline-variant rounded-md p-4 flex flex-col gap-2">
          {roles.map((role) => (
            <button
              key={role.id}
              type="button"
              onClick={() => selectRole(role)}
              className="text-start p-3 rounded border border-outline-variant"
            >
              <strong>{lang === 'ar' ? role.ar_name : role.en_name}</strong>
              <span className="font-mono text-mono-sm ms-2">{role.code}</span>
              <p className="font-body text-body-sm text-on-surface-variant">
                {role.user_count} {lang === 'ar' ? 'مستخدم' : 'users'}
                {role.is_system ? ` · ${lang === 'ar' ? 'نظامي' : 'system'}` : ''}
              </p>
            </button>
          ))}
        </section>
      )}

      {tab === 'matrix' && (
        <section className="bg-surface border border-outline-variant rounded-md p-4 flex flex-col gap-4">
          <div className="flex flex-wrap gap-2 items-center">
            <select
              value={selectedRole || ''}
              onChange={(event) => {
                const role = roles.find((item) => item.id === event.target.value);
                if (role) selectRole(role);
              }}
              className="px-3 py-2 rounded border border-outline-variant"
            >
              <option value="">{lang === 'ar' ? 'اختر دوراً' : 'Select a role'}</option>
              {roles.map((role) => (
                <option key={role.id} value={role.id}>
                  {lang === 'ar' ? role.ar_name : role.en_name}
                </option>
              ))}
            </select>
            {dirty ? (
              <span className="font-label text-label-sm text-warning">
                {lang === 'ar' ? 'تغييرات غير محفوظة' : 'Unsaved changes'}
              </span>
            ) : null}
            <button
              type="button"
              disabled={!selectedRole || busy}
              onClick={() => void saveRolePermissions()}
              className="px-3 py-2 rounded bg-primary text-on-primary font-label text-label-sm"
            >
              {lang === 'ar' ? 'حفظ' : 'Save'}
            </button>
          </div>
          {grouped.map(([module, items]) => (
            <div key={module} className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <h2 className="font-headline text-title-md">{module}</h2>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="font-label text-label-sm"
                    onClick={() => {
                      setDraftCodes((current) => [...new Set([...current, ...items.map((item) => item.code)])]);
                      setDirty(true);
                    }}
                  >
                    {lang === 'ar' ? 'تحديد الكل' : 'Select all'}
                  </button>
                  <button
                    type="button"
                    className="font-label text-label-sm"
                    onClick={() => {
                      const remove = new Set(items.map((item) => item.code));
                      setDraftCodes((current) => current.filter((code) => !remove.has(code)));
                      setDirty(true);
                    }}
                  >
                    {lang === 'ar' ? 'مسح الكل' : 'Clear all'}
                  </button>
                </div>
              </div>
              {items.map((item) => (
                <label key={item.code} className="flex items-center gap-2 font-body text-body-sm">
                  <input
                    type="checkbox"
                    checked={draftCodes.includes(item.code)}
                    onChange={() => toggleCode(item.code)}
                  />
                  <span>
                    {lang === 'ar' ? item.ar_name : item.en_name}
                    {item.is_sensitive ? ` · ${lang === 'ar' ? 'حساس' : 'sensitive'}` : ''}
                  </span>
                  <span className="font-mono text-mono-sm text-on-surface-variant">{item.code}</span>
                </label>
              ))}
            </div>
          ))}
        </section>
      )}

      {tab === 'scopes' && (
        <p className="font-body text-body-md text-on-surface-variant">
          {lang === 'ar'
            ? 'نطاقات المشروع والمخزن والقسم تُدار من واجهة المستخدم عبر /api/admin/users/:id/scopes.'
            : 'Project, warehouse, and department scopes are managed per user via /api/admin/users/:id/scopes.'}
        </p>
      )}

      {tab === 'audit' && (
        <section className="bg-surface border border-outline-variant rounded-md p-4 flex flex-col gap-2">
          {audit.map((row) => (
            <div key={String(row.id)} className="p-2 border-b border-outline-variant font-body text-body-sm">
              <span className="font-mono text-mono-sm">{String(row.action)}</span>
              {' · '}
              {String(row.actor_username || '—')}
              {' · '}
              {String(row.occurred_at || '')}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
