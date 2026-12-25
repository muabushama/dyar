'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  Cluster,
  DataTable,
  Dialog,
  EmptyState,
  ErrorState,
  Page,
  Section,
  SelectField,
  Stack,
  Skeleton,
  Surface,
  TextField,
} from '@/components/ui';
import { listProjects, type CrmProject } from '@/lib/crm-api';
import { dyarRequest } from '@/lib/dyar-api';
import { useDyar } from '@/lib/dyar-context';
import { later, tFor } from './crm/crm-ui';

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
  department_id: string | null;
  roles: Array<{ id: string; code: string; arName: string; enName: string }>;
  scopes?: Array<{ id?: string; scopeType: string; resourceId: string | null }>;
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

interface AdminDepartment {
  id: string;
  code: string;
  ar_name: string;
  en_name: string;
}

interface EffectivePayload {
  inherited: string[];
  grants: string[];
  denials: string[];
  effective: string[];
  scopes?: Array<{ id?: string; scopeType: string; resourceId: string | null }>;
}

const SCOPE_TYPES = [
  'all_resources',
  'assigned_projects',
  'selected_projects',
  'all_warehouses',
  'selected_warehouses',
  'own_department',
  'selected_departments',
  'own_assigned',
] as const;

function needsResource(scopeType: string) {
  return scopeType === 'selected_projects' || scopeType === 'selected_warehouses' || scopeType === 'selected_departments';
}

export function AdminScreen() {
  const { lang, showToast, session } = useDyar();
  const t = tFor(lang);
  const [tab, setTab] = useState<Tab>('users');
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [roles, setRoles] = useState<AdminRole[]>([]);
  const [permissions, setPermissions] = useState<AdminPermission[]>([]);
  const [departments, setDepartments] = useState<AdminDepartment[]>([]);
  const [projects, setProjects] = useState<CrmProject[]>([]);
  const [audit, setAudit] = useState<Array<Record<string, unknown>>>([]);
  const [search, setSearch] = useState('');
  const [committedSearch, setCommittedSearch] = useState('');
  const [selectedRole, setSelectedRole] = useState<string | null>(null);
  const [draftCodes, setDraftCodes] = useState<string[]>([]);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedUser, setSelectedUser] = useState<AdminUser | null>(null);
  const [effective, setEffective] = useState<EffectivePayload | null>(null);
  const [userRoleIds, setUserRoleIds] = useState<string[]>([]);
  const [scopeDraft, setScopeDraft] = useState<Array<{ scopeType: string; resourceId: string }>>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({ username: '', arName: '', enName: '', email: '', phone: '' });
  const [overrideCode, setOverrideCode] = useState('');
  const [overrideEffect, setOverrideEffect] = useState<'grant' | 'deny' | 'clear'>('grant');

  const can = useCallback(
    (code: string) => Boolean(session?.permissions.includes(code) || session?.isRoot),
    [session]
  );

  const load = useCallback(async () => {
    setLoadError(null);
    setLoading(true);
    try {
      const [userRows, roleRows, permissionRows, departmentRows, projectPage, auditRows] = await Promise.all([
        can('users.read')
          ? dyarRequest<AdminUser[]>(`/api/admin/users?search=${encodeURIComponent(committedSearch)}`)
          : Promise.resolve(null),
        can('roles.manage') || can('permissions.manage')
          ? dyarRequest<AdminRole[]>('/api/admin/roles')
          : Promise.resolve(null),
        can('permissions.manage') ? dyarRequest<AdminPermission[]>('/api/admin/permissions') : Promise.resolve(null),
        can('users.update') || can('users.create')
          ? dyarRequest<AdminDepartment[]>('/api/admin/departments')
          : Promise.resolve(null),
        can('projects.read') ? listProjects({ limit: 100 }) : Promise.resolve(null),
        can('audit.read') ? dyarRequest<Array<Record<string, unknown>>>('/api/admin/audit') : Promise.resolve(null),
      ]);
      if (userRows) setUsers(userRows);
      if (roleRows) setRoles(roleRows);
      if (permissionRows) setPermissions(permissionRows);
      if (departmentRows) setDepartments(departmentRows);
      if (projectPage) setProjects(projectPage.items);
      if (auditRows) setAudit(auditRows);
    } catch (error) {
      const message = error instanceof Error ? error.message : t('تعذر التحميل', 'Unable to load');
      setLoadError(message);
      showToast(message);
    } finally {
      setLoading(false);
    }
  }, [can, committedSearch, showToast, t]);

  useEffect(() => {
    const timer = window.setTimeout(() => setCommittedSearch(search), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => later(() => void loadRef.current()), [committedSearch]);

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
    setDraftCodes((current) => (current.includes(code) ? current.filter((item) => item !== code) : [...current, code]));
    setDirty(true);
  };

  const saveRolePermissions = async () => {
    if (!selectedRole) return;
    if (draftCodes.some((code) => permissions.find((item) => item.code === code)?.is_sensitive)) {
      const ok = window.confirm(t('تأكيد تغيير صلاحيات حساسة؟', 'Confirm sensitive permission changes?'));
      if (!ok) return;
    }
    setBusy(true);
    try {
      await dyarRequest(`/api/admin/roles/${selectedRole}/permissions`, {
        method: 'PUT',
        body: JSON.stringify({ codes: draftCodes }),
      });
      showToast(t('تم حفظ صلاحيات الدور', 'Role permissions saved'));
      setDirty(false);
      await load();
    } catch (error) {
      showToast(error instanceof Error ? error.message : t('تعذر الحفظ', 'Save failed'));
    } finally {
      setBusy(false);
    }
  };

  const openUser = async (user: AdminUser) => {
    setSelectedUser(user);
    setUserRoleIds((user.roles || []).map((role) => role.id));
    setScopeDraft(
      (user.scopes || []).map((scope) => ({
        scopeType: scope.scopeType,
        resourceId: scope.resourceId || '',
      }))
    );
    setEffective(null);
    try {
      const payload = await dyarRequest<EffectivePayload>(`/api/admin/users/${user.id}/effective`);
      setEffective(payload);
      if (payload.scopes?.length) {
        setScopeDraft(payload.scopes.map((scope) => ({ scopeType: scope.scopeType, resourceId: scope.resourceId || '' })));
      }
    } catch (error) {
      showToast(error instanceof Error ? error.message : t('تعذر التحميل', 'Unable to load'));
    }
  };

  const saveUserRoles = async () => {
    if (!selectedUser) return;
    setBusy(true);
    try {
      await dyarRequest(`/api/admin/users/${selectedUser.id}/roles`, {
        method: 'PUT',
        body: JSON.stringify({ roleIds: userRoleIds }),
      });
      showToast(t('تم حفظ أدوار المستخدم', 'User roles saved'));
      await load();
    } catch (error) {
      showToast(error instanceof Error ? error.message : t('تعذر الحفظ', 'Save failed'));
    } finally {
      setBusy(false);
    }
  };

  const saveScopes = async () => {
    if (!selectedUser) return;
    const invalid = scopeDraft.find((row) => needsResource(row.scopeType) && !row.resourceId);
    if (invalid) {
      showToast(t('النطاق المحدد يحتاج معرّف مورد', 'Selected scopes need a resource id'));
      return;
    }
    setBusy(true);
    try {
      await dyarRequest(`/api/admin/users/${selectedUser.id}/scopes`, {
        method: 'PUT',
        body: JSON.stringify({
          scopes: scopeDraft.map((row) => ({
            scopeType: row.scopeType,
            resourceId: needsResource(row.scopeType) ? row.resourceId : null,
          })),
        }),
      });
      showToast(t('تم حفظ النطاقات', 'Scopes saved'));
      await load();
      await openUser({ ...selectedUser });
    } catch (error) {
      showToast(error instanceof Error ? error.message : t('تعذر الحفظ', 'Save failed'));
    } finally {
      setBusy(false);
    }
  };

  const saveOverride = async () => {
    if (!selectedUser || !overrideCode) return;
    setBusy(true);
    try {
      await dyarRequest(`/api/admin/users/${selectedUser.id}/permissions`, {
        method: 'PUT',
        body: JSON.stringify({
          permissionCode: overrideCode,
          effect: overrideEffect === 'clear' ? null : overrideEffect,
        }),
      });
      showToast(t('تم حفظ الاستثناء', 'Override saved'));
      await openUser(selectedUser);
    } catch (error) {
      showToast(error instanceof Error ? error.message : t('تعذر الحفظ', 'Save failed'));
    } finally {
      setBusy(false);
    }
  };

  const createUser = async () => {
    if (!createForm.username.trim() || !createForm.arName.trim() || !createForm.enName.trim()) {
      showToast(t('الاسم واسم المستخدم مطلوبان', 'Username and names are required'));
      return;
    }
    setBusy(true);
    try {
      await dyarRequest('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          username: createForm.username.trim(),
          arName: createForm.arName.trim(),
          enName: createForm.enName.trim(),
          email: createForm.email.trim() || undefined,
          phone: createForm.phone.trim() || undefined,
        }),
      });
      showToast(t('تم إنشاء المستخدم', 'User created'));
      setCreateOpen(false);
      setCreateForm({ username: '', arName: '', enName: '', email: '', phone: '' });
      await load();
    } catch (error) {
      showToast(error instanceof Error ? error.message : t('تعذر الحفظ', 'Save failed'));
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

  const resourceOptions = (scopeType: string) => {
    if (scopeType === 'selected_projects') {
      return projects
        .map((project) => ({
          value: project.uid || '',
          label: `${project.code} — ${lang === 'ar' ? project.ar_name : project.en_name}`,
        }))
        .filter((item) => item.value);
    }
    if (scopeType === 'selected_departments') {
      return departments.map((dept) => ({
        value: dept.id,
        label: lang === 'ar' ? dept.ar_name : dept.en_name,
      }));
    }
    return [];
  };

  return (
    <Page>
      <Stack gap="sm">
        <h1 className="font-headline text-headline-lg text-primary">{t('المستخدمون والصلاحيات', 'Users & Permissions')}</h1>
        <p className="font-body text-body-md text-on-surface-variant">
          {t('الصلاحيات تُفرض على الخادم. هذه الواجهة للعرض والإدارة فقط.', 'Authorization is enforced on the server. This UI is administration only.')}
        </p>
      </Stack>
      {loadError ? <ErrorState message={loadError} /> : null}
      {loading ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-2/3" />
        </div>
      ) : null}
      <Cluster>
        {tabs
          .filter((item) => item.show)
          .map((item) => (
            <Button key={item.id} size="sm" variant={tab === item.id ? 'primary' : 'outline'} onClick={() => setTab(item.id)}>
              {lang === 'ar' ? item.ar : item.en}
            </Button>
          ))}
      </Cluster>

      {tab === 'users' && !loading && (
        <Section
          title={t('المستخدمون', 'Users')}
          actions={
            can('users.create') ? (
              <Button size="sm" onClick={() => setCreateOpen(true)}>
                {t('مستخدم جديد', 'New user')}
              </Button>
            ) : null
          }
        >
          <TextField value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t('بحث', 'Search')} />
          {users.length ? (
            <DataTable
              empty={t('لا مستخدمين', 'No users')}
              rowKey={(row) => row.id}
              rows={users}
              columns={[
                {
                  key: 'name',
                  header: t('الاسم', 'Name'),
                  render: (user) => (lang === 'ar' ? user.ar_name : user.en_name),
                },
                { key: 'username', header: t('اسم المستخدم', 'Username') },
                {
                  key: 'roles',
                  header: t('الأدوار', 'Roles'),
                  render: (user) => (user.roles || []).map((role) => (lang === 'ar' ? role.arName : role.enName)).join(' · ') || '—',
                },
                {
                  key: 'status',
                  header: t('الحالة', 'Status'),
                  render: (user) =>
                    `${user.is_active ? t('نشط', 'Active') : t('موقوف', 'Inactive')}${user.is_root ? ` · ${t('جذري', 'root')}` : ''}`,
                },
                {
                  key: 'actions',
                  header: t('إجراءات', 'Actions'),
                  render: (user) => (
                    <Button size="sm" variant="outline" onClick={() => void openUser(user)}>
                      {t('تفاصيل', 'Details')}
                    </Button>
                  ),
                },
              ]}
            />
          ) : (
            <EmptyState message={t('لا مستخدمين', 'No users')} />
          )}
        </Section>
      )}

      {tab === 'roles' && !loading && (
        <Section title={t('الأدوار', 'Roles')}>
          {roles.map((role) => (
            <button
              key={role.id}
              type="button"
              onClick={() => {
                selectRole(role);
                setTab('matrix');
              }}
              className="text-start p-3 rounded border border-outline-variant"
            >
              <strong>{lang === 'ar' ? role.ar_name : role.en_name}</strong>
              <span className="font-mono text-mono-sm ms-2">{role.code}</span>
              <p className="font-body text-body-sm text-on-surface-variant">
                {role.user_count} {t('مستخدم', 'users')}
                {role.is_system ? ` · ${t('نظامي', 'system')}` : ''}
              </p>
            </button>
          ))}
        </Section>
      )}

      {tab === 'matrix' && !loading && (
        <Section title={t('مصفوفة الصلاحيات', 'Permissions matrix')}>
          <Cluster>
            <SelectField
              value={selectedRole || ''}
              onChange={(event) => {
                const role = roles.find((item) => item.id === event.target.value);
                if (role) selectRole(role);
              }}
              options={roles.map((role) => ({
                value: role.id,
                label: lang === 'ar' ? role.ar_name : role.en_name,
              }))}
              placeholder={t('اختر دوراً', 'Select a role')}
            />
            {dirty ? <span className="font-label text-label-sm text-warning">{t('تغييرات غير محفوظة', 'Unsaved changes')}</span> : null}
            <Button disabled={!selectedRole || busy} onClick={() => void saveRolePermissions()}>
              {t('حفظ', 'Save')}
            </Button>
          </Cluster>
          {grouped.map(([module, items]) => (
            <Stack key={module} gap="sm">
              <Cluster className="justify-between">
                <h2 className="font-headline text-title-md">{module}</h2>
                <Cluster>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setDraftCodes((current) => [...new Set([...current, ...items.map((item) => item.code)])]);
                      setDirty(true);
                    }}
                  >
                    {t('تحديد الكل', 'Select all')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      const remove = new Set(items.map((item) => item.code));
                      setDraftCodes((current) => current.filter((code) => !remove.has(code)));
                      setDirty(true);
                    }}
                  >
                    {t('مسح الكل', 'Clear all')}
                  </Button>
                </Cluster>
              </Cluster>
              {items.map((item) => (
                <label key={item.code} className="flex items-center gap-2 font-body text-body-sm">
                  <input type="checkbox" checked={draftCodes.includes(item.code)} onChange={() => toggleCode(item.code)} />
                  <span>
                    {lang === 'ar' ? item.ar_name : item.en_name}
                    {item.is_sensitive ? ` · ${t('حساس', 'sensitive')}` : ''}
                  </span>
                  <span className="font-mono text-mono-sm text-on-surface-variant">{item.code}</span>
                </label>
              ))}
            </Stack>
          ))}
        </Section>
      )}

      {tab === 'scopes' && !loading && (
        <Section title={t('نطاقات الوصول', 'Access scopes')}>
          <p className="font-body text-body-sm text-on-surface-variant">
            {t(
              'النطاق الفارغ يمنع الوصول. اختر مستخدماً من قائمة المستخدمين ثم احفظ النطاقات عبر /api/admin/users/:id/scopes.',
              'Empty scopes deny access. Open a user from Users, then save scopes via /api/admin/users/:id/scopes.'
            )}
          </p>
          {users.map((user) => (
            <Surface key={user.id} padding="sm" className="flex items-center justify-between gap-2">
              <span>
                {lang === 'ar' ? user.ar_name : user.en_name} · {(user.scopes || []).map((scope) => scope.scopeType).join(', ') || t('بدون نطاق', 'No scopes')}
              </span>
              <Button size="sm" variant="outline" onClick={() => void openUser(user)}>
                {t('تعديل', 'Edit')}
              </Button>
            </Surface>
          ))}
        </Section>
      )}

      {tab === 'audit' && !loading && (
        <Section title={t('التدقيق', 'Audit')}>
          {audit.length ? (
            audit.map((row) => (
              <div key={String(row.id)} className="p-2 border-b border-outline-variant font-body text-body-sm">
                <span className="font-mono text-mono-sm">{String(row.action)}</span>
                {' · '}
                {String(row.actor_username || '—')}
                {' · '}
                {String(row.occurred_at || '')}
              </div>
            ))
          ) : (
            <EmptyState message={t('لا أحداث', 'No events')} />
          )}
        </Section>
      )}

      <Dialog
        open={Boolean(selectedUser)}
        onClose={() => setSelectedUser(null)}
        title={selectedUser ? (lang === 'ar' ? selectedUser.ar_name : selectedUser.en_name) : ''}
        closeLabel={t('إغلاق', 'Close')}
      >
        {selectedUser ? (
          <Stack>
            <p className="font-mono text-mono-sm">{selectedUser.username}</p>
            {can('users.update') ? (
              <Cluster>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    void dyarRequest(`/api/admin/users/${selectedUser.id}`, {
                      method: 'PATCH',
                      body: JSON.stringify({ isActive: !selectedUser.is_active }),
                    })
                      .then(() => {
                        showToast(t('تم تحديث الحالة', 'Status updated'));
                        setSelectedUser({ ...selectedUser, is_active: !selectedUser.is_active });
                        void load();
                      })
                      .catch((error: Error) => showToast(error.message))
                  }
                >
                  {selectedUser.is_active ? t('إيقاف', 'Deactivate') : t('تفعيل', 'Activate')}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    void dyarRequest(`/api/admin/users/${selectedUser.id}/reset-password`, { method: 'POST' })
                      .then(() => showToast(t('تم إنشاء طلب إعادة التعيين', 'Password reset initiated')))
                      .catch((error: Error) => showToast(error.message))
                  }
                >
                  {t('إعادة تعيين كلمة المرور', 'Reset password')}
                </Button>
              </Cluster>
            ) : null}

            {can('roles.manage') || can('users.update') ? (
              <Stack gap="sm">
                <h3 className="font-label text-label-md">{t('الأدوار', 'Roles')}</h3>
                {roles.map((role) => (
                  <label key={role.id} className="flex items-center gap-2 font-body text-body-sm">
                    <input
                      type="checkbox"
                      checked={userRoleIds.includes(role.id)}
                      onChange={(event) =>
                        setUserRoleIds((current) =>
                          event.target.checked ? [...current, role.id] : current.filter((id) => id !== role.id)
                        )
                      }
                    />
                    {lang === 'ar' ? role.ar_name : role.en_name}
                  </label>
                ))}
                <Button size="sm" disabled={busy} onClick={() => void saveUserRoles()}>
                  {t('حفظ الأدوار', 'Save roles')}
                </Button>
              </Stack>
            ) : null}

            {can('users.update') ? (
              <Stack gap="sm">
                <h3 className="font-label text-label-md">{t('النطاقات', 'Scopes')}</h3>
                <p className="font-body text-body-sm text-on-surface-variant">
                  {t('الحفظ يستبدل كل النطاقات. القائمة الفارغة تمنع الوصول للموارد.', 'Save replaces every scope. An empty list denies resource access.')}
                </p>
                {scopeDraft.map((row, index) => (
                  <Cluster key={`${row.scopeType}-${index}`} className="items-end">
                    <SelectField
                      label={t('النوع', 'Type')}
                      value={row.scopeType}
                      options={SCOPE_TYPES.map((value) => ({ value, label: value }))}
                      onChange={(event) => {
                        const next = [...scopeDraft];
                        next[index] = { ...next[index], scopeType: event.target.value, resourceId: '' };
                        setScopeDraft(next);
                      }}
                    />
                    {needsResource(row.scopeType) ? (
                      resourceOptions(row.scopeType).length ? (
                        <SelectField
                          label={t('المورد', 'Resource')}
                          value={row.resourceId}
                          options={resourceOptions(row.scopeType)}
                          placeholder={t('اختر', 'Select')}
                          onChange={(event) => {
                            const next = [...scopeDraft];
                            next[index] = { ...next[index], resourceId: event.target.value };
                            setScopeDraft(next);
                          }}
                        />
                      ) : (
                        <TextField
                          label={t('معرّف المورد', 'Resource id')}
                          dir="ltr"
                          value={row.resourceId}
                          onChange={(event) => {
                            const next = [...scopeDraft];
                            next[index] = { ...next[index], resourceId: event.target.value };
                            setScopeDraft(next);
                          }}
                        />
                      )
                    ) : null}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setScopeDraft(scopeDraft.filter((_, itemIndex) => itemIndex !== index))}
                    >
                      {t('حذف', 'Remove')}
                    </Button>
                  </Cluster>
                ))}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setScopeDraft([...scopeDraft, { scopeType: 'own_assigned', resourceId: '' }])}
                >
                  {t('إضافة نطاق', 'Add scope')}
                </Button>
                <Button size="sm" disabled={busy} onClick={() => void saveScopes()}>
                  {t('حفظ النطاقات', 'Save scopes')}
                </Button>
              </Stack>
            ) : null}

            {effective ? (
              <Stack gap="sm">
                <h3 className="font-label text-label-md">{t('الصلاحيات الفعلية', 'Effective permissions')}</h3>
                <p className="font-body text-body-sm text-on-surface-variant">
                  {t('موروث', 'Inherited')}: {effective.inherited.length} · {t('منح', 'Grants')}: {effective.grants.length} ·{' '}
                  {t('منع', 'Denials')}: {effective.denials.length} · {t('فعّال', 'Effective')}: {effective.effective.length}
                </p>
                <div className="max-h-40 overflow-auto font-mono text-mono-sm">
                  {effective.effective.map((code) => (
                    <div key={code}>{code}</div>
                  ))}
                </div>
                {can('users.update') ? (
                  <Cluster className="items-end">
                    <SelectField
                      label={t('استثناء صلاحية', 'Permission override')}
                      value={overrideCode}
                      options={permissions.map((item) => ({ value: item.code, label: item.code }))}
                      placeholder={t('اختر صلاحية', 'Pick a permission')}
                      onChange={(event) => setOverrideCode(event.target.value)}
                    />
                    <SelectField
                      label={t('الأثر', 'Effect')}
                      value={overrideEffect}
                      options={[
                        { value: 'grant', label: t('منح', 'Grant') },
                        { value: 'deny', label: t('منع', 'Deny') },
                        { value: 'clear', label: t('إزالة', 'Clear') },
                      ]}
                      onChange={(event) => setOverrideEffect(event.target.value as 'grant' | 'deny' | 'clear')}
                    />
                    <Button size="sm" disabled={busy || !overrideCode} onClick={() => void saveOverride()}>
                      {t('تطبيق', 'Apply')}
                    </Button>
                  </Cluster>
                ) : null}
              </Stack>
            ) : null}
          </Stack>
        ) : null}
      </Dialog>

      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t('مستخدم جديد', 'New user')}
        closeLabel={t('إغلاق', 'Close')}
        footer={
          <>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              {t('إلغاء', 'Cancel')}
            </Button>
            <Button disabled={busy} onClick={() => void createUser()}>
              {t('إنشاء', 'Create')}
            </Button>
          </>
        }
      >
        <Stack>
          <TextField required dir="ltr" label={t('اسم المستخدم', 'Username')} value={createForm.username} onChange={(event) => setCreateForm({ ...createForm, username: event.target.value })} />
          <TextField required label={t('الاسم العربي', 'Arabic name')} value={createForm.arName} onChange={(event) => setCreateForm({ ...createForm, arName: event.target.value })} />
          <TextField required label={t('الاسم الإنجليزي', 'English name')} value={createForm.enName} onChange={(event) => setCreateForm({ ...createForm, enName: event.target.value })} />
          <TextField dir="ltr" label={t('البريد', 'Email')} value={createForm.email} onChange={(event) => setCreateForm({ ...createForm, email: event.target.value })} />
          <TextField dir="ltr" label={t('الهاتف', 'Phone')} value={createForm.phone} onChange={(event) => setCreateForm({ ...createForm, phone: event.target.value })} />
        </Stack>
      </Dialog>
    </Page>
  );
}
