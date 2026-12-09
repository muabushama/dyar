'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  DatabaseBackup,
  Download,
  ShieldCheck,
  Trash2,
  Upload,
  UserPlus,
  RotateCcw,
} from 'lucide-react';
import { useDyar } from '@/lib/dyar-context';
import { ALL_MODULE_IDS, NAV_MODULES, ROLES, defaultModulesForRole } from '@/lib/dyar-data';
import { DyarBackup, ModuleId, RoleId } from '@/lib/dyar-types';

const EMPTY_FORM = {
  username: '',
  password: '',
  arName: '',
  enName: '',
  email: '',
  phone: '',
  role: 'sales_mgr' as RoleId,
  modules: defaultModulesForRole('sales_mgr'),
  initialsAr: '',
  initialsEn: '',
};

export function SettingsScreen() {
  const {
    lang,
    accounts,
    activeAccount,
    createAccount,
    updateAccount,
    deleteAccount,
    exportBackup,
    importBackup,
    wipeOperationalData,
    resetDemoData,
    showToast,
  } = useDyar();

  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);

  const canManage = Boolean(
    activeAccount &&
      (activeAccount.role === 'ceo' ||
        activeAccount.role === 'superadmin' ||
        activeAccount.modules.includes('settings'))
  );

  const roleLabel = (role: RoleId) => {
    const found = ROLES.find((item) => item.id === role);
    return found ? (lang === 'ar' ? found.ar : found.en) : role;
  };

  const moduleLabel = (id: ModuleId) => {
    const found = NAV_MODULES.find((item) => item.id === id);
    return found ? (lang === 'ar' ? found.ar : found.en) : id;
  };

  const setRoleAndModules = (role: RoleId) => {
    setForm((prev) => ({ ...prev, role, modules: defaultModulesForRole(role) }));
  };

  const toggleModule = (id: ModuleId) => {
    setForm((prev) => ({
      ...prev,
      modules: prev.modules.includes(id)
        ? prev.modules.filter((moduleId) => moduleId !== id)
        : [...prev.modules, id],
    }));
  };

  const startEdit = (id: string) => {
    const account = accounts.find((item) => item.id === id);
    if (!account) return;
    setEditingId(id);
    setForm({
      username: account.username,
      password: '',
      arName: account.arName,
      enName: account.enName,
      email: account.email,
      phone: account.phone,
      role: account.role,
      modules: account.modules.length ? account.modules : defaultModulesForRole(account.role),
      initialsAr: account.initialsAr,
      initialsEn: account.initialsEn,
    });
  };

  const resetForm = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.username.trim() || !form.arName.trim() || !form.enName.trim()) {
      showToast(lang === 'ar' ? 'أكمل بيانات الحساب الأساسية' : 'Fill in the required account fields');
      return;
    }
    if (!editingId && form.password.length < 6) {
      showToast(lang === 'ar' ? 'كلمة المرور يجب ألا تقل عن 6 أحرف' : 'Password must be at least 6 characters');
      return;
    }
    if (form.modules.length === 0) {
      showToast(lang === 'ar' ? 'حدد صلاحية قسم واحدة على الأقل' : 'Select at least one module permission');
      return;
    }

    if (editingId) {
      const payload: Record<string, unknown> = {
        username: form.username.trim(),
        arName: form.arName.trim(),
        enName: form.enName.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        role: form.role,
        modules: form.modules,
        initialsAr: form.initialsAr.trim(),
        initialsEn: form.initialsEn.trim(),
      };
      if (form.password.length >= 6) {
        payload.password = form.password;
      }
      updateAccount(editingId, payload);
    } else {
      createAccount({
        username: form.username.trim(),
        password: form.password,
        arName: form.arName.trim(),
        enName: form.enName.trim(),
        email: form.email.trim() || undefined,
        phone: form.phone.trim() || undefined,
        role: form.role,
        modules: form.modules,
        initialsAr: form.initialsAr.trim() || undefined,
        initialsEn: form.initialsEn.trim() || undefined,
      });
    }
    resetForm();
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
      showToast(lang === 'ar' ? 'تم تنزيل النسخة الاحتياطية' : 'Backup file downloaded');
    } catch {
      showToast(lang === 'ar' ? 'تعذر تصدير النسخة الاحتياطية' : 'Could not export backup');
    } finally {
      setBusy(false);
    }
  };

  const handleImportFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const confirmed = window.confirm(
      lang === 'ar'
        ? 'سيتم استبدال البيانات التشغيلية الحالية بالنسخة الاحتياطية. هل تريد المتابعة؟'
        : 'Current operational data will be replaced by this backup. Continue?'
    );
    if (!confirmed) return;
    try {
      const parsed = JSON.parse(await file.text()) as DyarBackup;
      if (parsed.version !== 1 || !parsed.state) {
        throw new Error('invalid');
      }
      importBackup(parsed);
    } catch {
      showToast(lang === 'ar' ? 'ملف النسخة الاحتياطية غير صالح' : 'Invalid backup file');
    }
  };

  const handleWipe = () => {
    const confirmed = window.confirm(
      lang === 'ar'
        ? 'سيتم مسح كل البيانات التشغيلية مع الإبقاء على الحسابات. لا يمكن التراجع. هل تريد المتابعة؟'
        : 'This will wipe all operational data and keep accounts. This cannot be undone. Continue?'
    );
    if (confirmed) wipeOperationalData();
  };

  const handleResetDemo = () => {
    const confirmed = window.confirm(
      lang === 'ar'
        ? 'ستُعاد البيانات التجريبية الافتراضية. هل تريد المتابعة؟'
        : 'Default demo data will be restored. Continue?'
    );
    if (confirmed) resetDemoData();
  };

  const adminCount = useMemo(
    () => accounts.filter((account) => account.isActive && (account.role === 'ceo' || account.role === 'superadmin')).length,
    [accounts]
  );

  if (!canManage) {
    return (
      <div className="max-w-xl bg-surface border border-outline-variant rounded-md p-6">
        <h1 className="font-headline text-headline-lg text-primary">
          {lang === 'ar' ? 'الإعدادات' : 'Settings'}
        </h1>
        <p className="font-body text-body-md text-on-surface-variant mt-2">
          {lang === 'ar'
            ? 'هذه الصفحة متاحة فقط للحسابات التي تملك صلاحية الإعدادات.'
            : 'This page is available only to accounts with Settings permission.'}
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <section>
        <h1 className="font-headline text-headline-lg text-primary">
          {lang === 'ar' ? 'إعدادات النظام والحسابات' : 'System Settings & Accounts'}
        </h1>
        <p className="font-body text-body-md text-on-surface-variant">
          {lang === 'ar'
            ? 'النسخ الاحتياطي، مسح البيانات، واستيراد نسخة سابقة، مع إنشاء الحسابات وتحديد صلاحيات الأقسام بالكامل'
            : 'Backup, wipe, and restore data, and create accounts with full module permissions'}
        </p>
      </section>

      <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        <article className="bg-surface border border-outline-variant rounded-md p-5 flex flex-col gap-3">
          <div className="flex items-center gap-2 text-primary">
            <Download className="w-4.5 h-4.5 text-accent" />
            <h2 className="font-headline text-title-md">
              {lang === 'ar' ? 'نسخ احتياطي' : 'Backup'}
            </h2>
          </div>
          <p className="font-body text-body-sm text-on-surface-variant flex-1">
            {lang === 'ar'
              ? 'تنزيل ملف JSON يشمل البيانات التشغيلية والحسابات'
              : 'Download a JSON file with operational data and accounts'}
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleExport()}
            className="px-3 py-2 rounded bg-primary text-on-primary font-label text-label-md"
          >
            {lang === 'ar' ? 'تنزيل النسخة الاحتياطية' : 'Download Backup'}
          </button>
        </article>

        <article className="bg-surface border border-outline-variant rounded-md p-5 flex flex-col gap-3">
          <div className="flex items-center gap-2 text-primary">
            <Upload className="w-4.5 h-4.5 text-accent" />
            <h2 className="font-headline text-title-md">
              {lang === 'ar' ? 'استيراد نسخة احتياطية' : 'Import Backup'}
            </h2>
          </div>
          <p className="font-body text-body-sm text-on-surface-variant flex-1">
            {lang === 'ar'
              ? 'استبدال البيانات الحالية بملف نسخة احتياطية سابق'
              : 'Replace current data with a previous backup file'}
          </p>
          <input
            ref={importRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(event) => void handleImportFile(event)}
          />
          <button
            type="button"
            onClick={() => importRef.current?.click()}
            className="px-3 py-2 rounded border border-outline-variant bg-surface hover:bg-surface-container font-label text-label-md text-primary"
          >
            {lang === 'ar' ? 'اختيار ملف واستيراد' : 'Choose File & Import'}
          </button>
        </article>

        <article className="bg-surface border border-outline-variant rounded-md p-5 flex flex-col gap-3">
          <div className="flex items-center gap-2 text-primary">
            <Trash2 className="w-4.5 h-4.5 text-danger" />
            <h2 className="font-headline text-title-md">
              {lang === 'ar' ? 'مسح البيانات' : 'Wipe Data'}
            </h2>
          </div>
          <p className="font-body text-body-sm text-on-surface-variant flex-1">
            {lang === 'ar'
              ? 'حذف المشاريع والعملاء وطلبات الاستلام مع الإبقاء على الحسابات'
              : 'Delete projects, leads, and IRs while keeping user accounts'}
          </p>
          <button
            type="button"
            onClick={handleWipe}
            className="px-3 py-2 rounded bg-danger text-on-danger font-label text-label-md"
          >
            {lang === 'ar' ? 'مسح البيانات التشغيلية' : 'Wipe Operational Data'}
          </button>
        </article>

        <article className="bg-surface border border-outline-variant rounded-md p-5 flex flex-col gap-3">
          <div className="flex items-center gap-2 text-primary">
            <RotateCcw className="w-4.5 h-4.5 text-accent" />
            <h2 className="font-headline text-title-md">
              {lang === 'ar' ? 'استعادة البيانات التجريبية' : 'Restore Demo Data'}
            </h2>
          </div>
          <p className="font-body text-body-sm text-on-surface-variant flex-1">
            {lang === 'ar'
              ? 'إعادة ضبط النظام إلى بيانات ديار التجريبية الافتراضية'
              : 'Reset the system back to DYAR default demo records'}
          </p>
          <button
            type="button"
            onClick={handleResetDemo}
            className="px-3 py-2 rounded border border-outline-variant bg-surface hover:bg-surface-container font-label text-label-md text-primary"
          >
            {lang === 'ar' ? 'استعادة البيانات الافتراضية' : 'Restore Defaults'}
          </button>
        </article>
      </section>

      <section className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSubmit}
          className="xl:col-span-5 bg-surface border border-outline-variant rounded-md p-5 flex flex-col gap-4"
        >
          <div className="flex items-center justify-between gap-3 border-b border-outline-variant pb-3">
            <h2 className="font-headline text-title-lg text-primary flex items-center gap-2">
              <UserPlus className="w-5 h-5 text-accent" />
              <span>
                {editingId
                  ? lang === 'ar'
                    ? 'تعديل الحساب'
                    : 'Edit Account'
                  : lang === 'ar'
                    ? 'إنشاء حساب جديد'
                    : 'Create New Account'}
              </span>
            </h2>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="text-label-sm font-label text-accent hover:underline"
              >
                {lang === 'ar' ? 'حساب جديد' : 'New account'}
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-on-surface-variant">
                {lang === 'ar' ? 'اسم المستخدم' : 'Username'}
              </span>
              <input
                required
                value={form.username}
                onChange={(event) => setForm((prev) => ({ ...prev, username: event.target.value }))}
                className="rounded border border-outline-variant bg-surface-subtle px-3 py-2 text-body-sm focus:border-accent focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-on-surface-variant">
                {editingId
                  ? lang === 'ar'
                    ? 'كلمة مرور جديدة (اختياري)'
                    : 'New password (optional)'
                  : lang === 'ar'
                    ? 'كلمة المرور'
                    : 'Password'}
              </span>
              <input
                type="password"
                required={!editingId}
                value={form.password}
                onChange={(event) => setForm((prev) => ({ ...prev, password: event.target.value }))}
                className="rounded border border-outline-variant bg-surface-subtle px-3 py-2 text-body-sm focus:border-accent focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-on-surface-variant">
                {lang === 'ar' ? 'الاسم بالعربية' : 'Arabic name'}
              </span>
              <input
                required
                value={form.arName}
                onChange={(event) => setForm((prev) => ({ ...prev, arName: event.target.value }))}
                className="rounded border border-outline-variant bg-surface-subtle px-3 py-2 text-body-sm focus:border-accent focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-on-surface-variant">
                {lang === 'ar' ? 'الاسم بالإنجليزية' : 'English name'}
              </span>
              <input
                required
                value={form.enName}
                onChange={(event) => setForm((prev) => ({ ...prev, enName: event.target.value }))}
                className="rounded border border-outline-variant bg-surface-subtle px-3 py-2 text-body-sm focus:border-accent focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-on-surface-variant">
                {lang === 'ar' ? 'البريد' : 'Email'}
              </span>
              <input
                value={form.email}
                onChange={(event) => setForm((prev) => ({ ...prev, email: event.target.value }))}
                className="rounded border border-outline-variant bg-surface-subtle px-3 py-2 text-body-sm focus:border-accent focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-on-surface-variant">
                {lang === 'ar' ? 'الهاتف' : 'Phone'}
              </span>
              <input
                value={form.phone}
                onChange={(event) => setForm((prev) => ({ ...prev, phone: event.target.value }))}
                className="rounded border border-outline-variant bg-surface-subtle px-3 py-2 text-body-sm focus:border-accent focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-1 sm:col-span-2">
              <span className="font-label text-label-sm text-on-surface-variant">
                {lang === 'ar' ? 'الدور الوظيفي' : 'Role'}
              </span>
              <select
                value={form.role}
                onChange={(event) => setRoleAndModules(event.target.value as RoleId)}
                className="rounded border border-outline-variant bg-surface-subtle px-3 py-2 text-body-sm focus:border-accent focus:outline-none"
              >
                {ROLES.map((role) => (
                  <option key={role.id} value={role.id}>
                    {lang === 'ar' ? role.ar : role.en} — {lang === 'ar' ? role.scopeAr : role.scopeEn}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-label text-label-md text-primary flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-accent" />
                {lang === 'ar' ? 'صلاحيات الأقسام' : 'Module Permissions'}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setForm((prev) => ({ ...prev, modules: [...ALL_MODULE_IDS] }))}
                  className="text-label-sm font-label text-accent hover:underline"
                >
                  {lang === 'ar' ? 'تحديد الكل' : 'Select all'}
                </button>
                <button
                  type="button"
                  onClick={() => setForm((prev) => ({ ...prev, modules: defaultModulesForRole(prev.role) }))}
                  className="text-label-sm font-label text-accent hover:underline"
                >
                  {lang === 'ar' ? 'صلاحيات الدور' : 'Role defaults'}
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {NAV_MODULES.map((module) => {
                const checked = form.modules.includes(module.id);
                return (
                  <label
                    key={module.id}
                    className={`flex items-center gap-2 rounded border px-2.5 py-2 cursor-pointer ${
                      checked
                        ? 'border-accent bg-accent-container/40'
                        : 'border-outline-variant bg-surface-subtle'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleModule(module.id)}
                    />
                    <span className="font-label text-label-sm text-on-surface">
                      {lang === 'ar' ? module.ar : module.en}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          <button
            type="submit"
            className="px-4 py-2.5 rounded bg-accent text-on-accent font-label text-label-md"
          >
            {editingId
              ? lang === 'ar'
                ? 'حفظ تعديلات الحساب'
                : 'Save Account Changes'
              : lang === 'ar'
                ? 'إنشاء الحساب'
                : 'Create Account'}
          </button>
        </form>

        <div className="xl:col-span-7 bg-surface border border-outline-variant rounded-md overflow-hidden">
          <header className="p-4 border-b border-outline-variant flex items-center justify-between">
            <h2 className="font-headline text-title-lg text-primary flex items-center gap-2">
              <DatabaseBackup className="w-5 h-5 text-accent" />
              <span>{lang === 'ar' ? 'الحسابات الحالية' : 'Current Accounts'}</span>
            </h2>
            <span className="px-2.5 py-0.5 rounded-full bg-info-container text-on-info-container font-label text-label-sm tabular-nums">
              {accounts.length}
            </span>
          </header>
          <div className="overflow-x-auto">
            <table className="w-full text-start border-collapse">
              <thead className="bg-surface-container-low border-b border-outline-variant">
                <tr>
                  {(lang === 'ar'
                    ? ['الحساب', 'الدور', 'الأقسام', 'الحالة', 'إجراءات']
                    : ['Account', 'Role', 'Modules', 'Status', 'Actions']
                  ).map((col) => (
                    <th
                      key={col}
                      className="px-4 py-3 text-start font-label text-label-md text-on-surface-variant whitespace-nowrap"
                    >
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {accounts.map((account) => {
                  const isLastAdmin =
                    (account.role === 'ceo' || account.role === 'superadmin') && adminCount <= 1;
                  return (
                    <tr key={account.id} className="align-top">
                      <td className="px-4 py-3">
                        <div className="flex flex-col">
                          <span className="font-label text-label-md text-primary">
                            {lang === 'ar' ? account.arName : account.enName}
                          </span>
                          <span className="font-mono text-mono-sm text-on-surface-variant">
                            {account.username}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3 font-body text-body-sm text-on-surface">
                        {roleLabel(account.role)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {account.modules.slice(0, 4).map((moduleId) => (
                            <span
                              key={moduleId}
                              className="px-2 py-0.5 rounded-full bg-surface-container-low font-label text-label-sm text-on-surface-variant"
                            >
                              {moduleLabel(moduleId)}
                            </span>
                          ))}
                          {account.modules.length > 4 && (
                            <span className="font-label text-label-sm text-on-surface-variant">
                              +{account.modules.length - 4}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2 py-0.5 rounded-full font-label text-label-sm ${
                            account.isActive
                              ? 'bg-success-container text-on-success-container'
                              : 'bg-danger-container text-on-danger-container'
                          }`}
                        >
                          {account.isActive
                            ? lang === 'ar'
                              ? 'نشط'
                              : 'Active'
                            : lang === 'ar'
                              ? 'موقوف'
                              : 'Inactive'}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => startEdit(account.id)}
                            className="px-2.5 py-1 rounded border border-outline-variant font-label text-label-sm text-primary"
                          >
                            {lang === 'ar' ? 'تعديل' : 'Edit'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateAccount(account.id, { isActive: !account.isActive })
                            }
                            className="px-2.5 py-1 rounded border border-outline-variant font-label text-label-sm text-primary"
                          >
                            {account.isActive
                              ? lang === 'ar'
                                ? 'إيقاف'
                                : 'Disable'
                              : lang === 'ar'
                                ? 'تفعيل'
                                : 'Enable'}
                          </button>
                          <button
                            type="button"
                            disabled={isLastAdmin}
                            onClick={() => {
                              const confirmed = window.confirm(
                                lang === 'ar' ? 'حذف هذا الحساب نهائياً؟' : 'Permanently delete this account?'
                              );
                              if (confirmed) deleteAccount(account.id);
                            }}
                            className="px-2.5 py-1 rounded border border-danger text-danger font-label text-label-sm disabled:opacity-40"
                          >
                            {lang === 'ar' ? 'حذف' : 'Delete'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}
