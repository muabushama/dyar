'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Button,
  Cluster,
  DataTable,
  Dialog,
  EmptyState,
  ErrorState,
  Page,
  Section,
  Stack,
  Skeleton,
  Surface,
  TextField,
} from '@/components/ui';
import { dyarRequest } from '@/lib/dyar-api';
import { useDyar } from '@/lib/dyar-context';
import { DyarBackup } from '@/lib/dyar-types';
import { later, tFor } from './crm/crm-ui';

interface AdminUserRow {
  id: string;
  username: string;
  ar_name: string;
  en_name: string;
  email: string | null;
  phone?: string | null;
  is_active: boolean;
  is_root: boolean;
  roles: Array<{ id: string; code: string; arName: string; enName: string }>;
}

export function SettingsScreen() {
  const {
    lang,
    session,
    hasPermission,
    setActiveModule,
    exportBackup,
    importBackup,
    wipeOperationalData,
    resetDemoData,
    logout,
    showToast,
  } = useDyar();
  const t = tFor(lang);

  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [usersLoading, setUsersLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({ username: '', arName: '', enName: '', email: '', phone: '' });
  const [passwordForm, setPasswordForm] = useState({ currentPassword: '', nextPassword: '' });

  const canUsers = hasPermission('users.read');
  const canCreate = hasPermission('users.create');
  const canUpdate = hasPermission('users.update') || hasPermission('users.deactivate');
  const canBackup = hasPermission('backups.export');
  const canRestore = hasPermission('backups.restore');
  const canReset = hasPermission('demo.reset');

  const loadUsers = useCallback(async () => {
    if (!canUsers) {
      setUsers([]);
      setUsersLoading(false);
      return;
    }
    setLoadError(null);
    setUsersLoading(true);
    try {
      setUsers(await dyarRequest<AdminUserRow[]>('/api/admin/users'));
    } catch (error) {
      const message = error instanceof Error ? error.message : t('تعذر تحميل المستخدمين', 'Unable to load users');
      setLoadError(message);
    } finally {
      setUsersLoading(false);
    }
  }, [canUsers, t]);

  const loadUsersRef = useRef(loadUsers);
  loadUsersRef.current = loadUsers;
  useEffect(() => later(() => void loadUsersRef.current()), [canUsers]);

  const handlePassword = async () => {
    if (passwordForm.nextPassword.length < 12) {
      showToast(t('كلمة المرور الجديدة يجب ألا تقل عن 12 حرفاً', 'New password must be at least 12 characters'));
      return;
    }
    setBusy(true);
    try {
      await dyarRequest('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify(passwordForm),
      });
      showToast(t('تم تغيير كلمة المرور. سجّل الدخول مجدداً.', 'Password changed. Sign in again.'));
      setPasswordForm({ currentPassword: '', nextPassword: '' });
      await logout();
    } catch (error) {
      showToast(error instanceof Error ? error.message : t('تعذر التغيير', 'Change failed'));
    } finally {
      setBusy(false);
    }
  };

  const handleCreate = async () => {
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
      showToast(t('تم إنشاء المستخدم. الأدوار تُدار من شاشة الصلاحيات.', 'User created. Roles are managed in Admin.'));
      setCreateForm({ username: '', arName: '', enName: '', email: '', phone: '' });
      setCreateOpen(false);
      await loadUsers();
    } catch (error) {
      showToast(error instanceof Error ? error.message : t('تعذر الحفظ', 'Save failed'));
    } finally {
      setBusy(false);
    }
  };

  const toggleActive = async (user: AdminUserRow) => {
    setBusy(true);
    try {
      await dyarRequest(`/api/admin/users/${encodeURIComponent(user.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !user.is_active }),
      });
      showToast(t('تم تحديث الحالة', 'Status updated'));
      await loadUsers();
    } catch (error) {
      showToast(error instanceof Error ? error.message : t('تعذر التحديث', 'Update failed'));
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async () => {
    setBusy(true);
    try {
      const backup = await exportBackup();
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `dyar-backup-${backup.exportedAt.slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
      showToast(t('تم تنزيل النسخة الاحتياطية', 'Backup file downloaded'));
    } catch {
      showToast(t('تعذر تصدير النسخة الاحتياطية', 'Could not export backup'));
    } finally {
      setBusy(false);
    }
  };

  const handleImportFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const confirmed = window.confirm(
      t(
        'سيتم استبدال البيانات التشغيلية الحالية بالنسخة الاحتياطية. هل تريد المتابعة؟',
        'Current operational data will be replaced by this backup. Continue?'
      )
    );
    if (!confirmed) return;
    try {
      const parsed = JSON.parse(await file.text()) as DyarBackup;
      if (parsed.version !== 1 || !parsed.state) throw new Error('invalid');
      importBackup(parsed);
    } catch {
      showToast(t('ملف النسخة الاحتياطية غير صالح', 'Invalid backup file'));
    }
  };

  return (
    <Page>
      <Stack gap="sm">
        <h1 className="font-headline text-headline-lg text-primary">
          {t('إعدادات النظام', 'System Settings')}
        </h1>
        <p className="font-body text-body-md text-on-surface-variant">
          {t(
            'الملف الشخصي من الجلسة الحالية. إدارة المستخدمين عبر واجهات الإدارة، وليس الحسابات التجريبية القديمة.',
            'Profile comes from the current session. Users are managed through admin APIs, not legacy accounts.'
          )}
        </p>
      </Stack>

      <Section title={t('المستخدم الحالي', 'Current user')}>
          {session ? (
            <Stack gap="sm">
              <p className="font-label text-label-lg text-primary">
                {lang === 'ar' ? session.arName : session.enName}
              </p>
              <p className="font-mono text-mono-sm text-on-surface-variant">{session.username}</p>
              <p className="font-body text-body-sm text-on-surface-variant">
                {(session.roles || []).map((role) => (lang === 'ar' ? role.arName : role.enName)).join(' · ') ||
                  t('بدون دور', 'No role')}
              </p>
              <Cluster>
                <TextField
                  type="password"
                  label={t('كلمة المرور الحالية', 'Current password')}
                  value={passwordForm.currentPassword}
                  onChange={(event) =>
                    setPasswordForm((prev) => ({ ...prev, currentPassword: event.target.value }))
                  }
                />
                <TextField
                  type="password"
                  label={t('كلمة المرور الجديدة', 'New password')}
                  value={passwordForm.nextPassword}
                  onChange={(event) =>
                    setPasswordForm((prev) => ({ ...prev, nextPassword: event.target.value }))
                  }
                />
                <Button variant="accent" disabled={busy} onClick={() => void handlePassword()}>
                  {t('تغيير كلمة المرور', 'Change password')}
                </Button>
              </Cluster>
            </Stack>
          ) : (
            <ErrorState message={t('لا توجد جلسة نشطة', 'No active session')} />
          )}
        </Section>

      <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        <Surface className="flex flex-col gap-3">
          <h2 className="font-headline text-title-md text-primary">{t('نسخ احتياطي', 'Backup')}</h2>
          {canBackup ? (
            <Button disabled={busy} onClick={() => void handleExport()}>
              {t('تنزيل النسخة الاحتياطية', 'Download Backup')}
            </Button>
          ) : (
            <EmptyState message={t('غير متاح — يحتاج صلاحية تصدير النسخ', 'Unavailable — backups.export required')} />
          )}
        </Surface>
        <Surface className="flex flex-col gap-3">
          <h2 className="font-headline text-title-md text-primary">{t('استيراد نسخة', 'Import backup')}</h2>
          {canRestore ? (
            <label className="font-label text-label-md text-primary">
              <input type="file" accept="application/json,.json" onChange={(event) => void handleImportFile(event)} />
            </label>
          ) : (
            <EmptyState message={t('غير متاح — يحتاج صلاحية الاستعادة', 'Unavailable — backups.restore required')} />
          )}
        </Surface>
        <Surface className="flex flex-col gap-3">
          <h2 className="font-headline text-title-md text-primary">{t('مسح البيانات', 'Wipe data')}</h2>
          {canRestore ? (
            <Button
              variant="danger"
              onClick={() => {
                if (
                  window.confirm(
                    t(
                      'سيتم مسح البيانات التشغيلية. لا يمكن التراجع. هل تريد المتابعة؟',
                      'This will wipe operational data. This cannot be undone. Continue?'
                    )
                  )
                ) {
                  wipeOperationalData();
                }
              }}
            >
              {t('مسح البيانات التشغيلية', 'Wipe Operational Data')}
            </Button>
          ) : (
            <EmptyState message={t('غير متاح — يحتاج صلاحية الاستعادة', 'Unavailable — backups.restore required')} />
          )}
        </Surface>
        <Surface className="flex flex-col gap-3">
          <h2 className="font-headline text-title-md text-primary">{t('استعادة تجريبية', 'Restore demo')}</h2>
          {canReset ? (
            <Button
              variant="outline"
              onClick={() => {
                if (window.confirm(t('ستُعاد البيانات التجريبية. هل تريد المتابعة؟', 'Default demo data will be restored. Continue?'))) {
                  resetDemoData();
                }
              }}
            >
              {t('استعادة البيانات الافتراضية', 'Restore Defaults')}
            </Button>
          ) : (
            <EmptyState message={t('غير متاح — يحتاج صلاحية إعادة الضبط', 'Unavailable — demo.reset required')} />
          )}
        </Surface>
      </section>

      <Section
        title={t('المستخدمون', 'Users')}
        actions={
          <Cluster>
            {canCreate && (
              <Button variant="accent" onClick={() => setCreateOpen(true)}>
                {t('مستخدم جديد', 'New user')}
              </Button>
            )}
            <Button variant="outline" onClick={() => setActiveModule('admin')}>
              {t('الأدوار والصلاحيات', 'Roles & permissions')}
            </Button>
          </Cluster>
        }
      >
        {!canUsers ? (
          <EmptyState
            message={t(
              'غير متاح — يحتاج users.read. إدارة الأدوار من شاشة المستخدمين والصلاحيات.',
              'Unavailable — users.read required. Manage roles from Users & Permissions.'
            )}
          />
        ) : loadError ? (
          <ErrorState message={loadError} />
        ) : usersLoading ? (
          <div className="flex flex-col gap-2">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-2/3" />
          </div>
        ) : (
          <DataTable
            empty={t('لا يوجد مستخدمون', 'No users')}
            rowKey={(user) => user.id}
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
                render: (user) =>
                  (user.roles || []).map((role) => (lang === 'ar' ? role.arName : role.enName)).join(' · ') || '—',
              },
              {
                key: 'status',
                header: t('الحالة', 'Status'),
                render: (user) => (user.is_active ? t('نشط', 'Active') : t('موقوف', 'Inactive')),
              },
              {
                key: 'actions',
                header: t('إجراء', 'Action'),
                render: (user) =>
                  canUpdate ? (
                    <Button size="sm" variant="outline" disabled={busy || user.is_root} onClick={() => void toggleActive(user)}>
                      {user.is_active ? t('إيقاف', 'Disable') : t('تفعيل', 'Enable')}
                    </Button>
                  ) : (
                    '—'
                  ),
              },
            ]}
          />
        )}
      </Section>

      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t('إنشاء مستخدم', 'Create user')}
      >
        <Stack>
          <TextField
            label={t('اسم المستخدم', 'Username')}
            value={createForm.username}
            onChange={(event) => setCreateForm((prev) => ({ ...prev, username: event.target.value }))}
          />
          <TextField
            label={t('الاسم بالعربية', 'Arabic name')}
            value={createForm.arName}
            onChange={(event) => setCreateForm((prev) => ({ ...prev, arName: event.target.value }))}
          />
          <TextField
            label={t('الاسم بالإنجليزية', 'English name')}
            value={createForm.enName}
            onChange={(event) => setCreateForm((prev) => ({ ...prev, enName: event.target.value }))}
          />
          <TextField
            label={t('البريد', 'Email')}
            value={createForm.email}
            onChange={(event) => setCreateForm((prev) => ({ ...prev, email: event.target.value }))}
          />
          <TextField
            label={t('الهاتف', 'Phone')}
            value={createForm.phone}
            onChange={(event) => setCreateForm((prev) => ({ ...prev, phone: event.target.value }))}
          />
          <Cluster className="justify-end">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              {t('إلغاء', 'Cancel')}
            </Button>
            <Button variant="accent" disabled={busy} onClick={() => void handleCreate()}>
              {t('إنشاء', 'Create')}
            </Button>
          </Cluster>
        </Stack>
      </Dialog>
    </Page>
  );
}
