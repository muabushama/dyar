'use client';

import React, { useState } from 'react';
import { DyarLogo } from '@/components/dyar-logo';
import { DyarFooter } from '@/components/dyar-footer';

export function LoginScreen({
  lang,
  onToggleLang,
  onSubmit,
  error,
  busy,
}: {
  lang: 'ar' | 'en';
  onToggleLang: () => void;
  onSubmit: (username: string, password: string) => Promise<void>;
  error: string | null;
  busy: boolean;
}) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  return (
    <div className="min-h-screen bg-background text-on-background flex flex-col">
      <div className="flex-1 flex items-center justify-center p-6">
        <form
          className="w-full max-w-md bg-surface border border-outline-variant rounded-md p-6 flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void onSubmit(username, password);
          }}
        >
          <div className="flex items-center justify-between">
            <DyarLogo size="lg" />
            <button
              type="button"
              onClick={onToggleLang}
              className="font-label text-label-sm text-on-surface-variant"
            >
              {lang === 'ar' ? 'EN' : 'عربي'}
            </button>
          </div>
          <h1 className="font-headline text-headline-sm text-primary">
            {lang === 'ar' ? 'تسجيل الدخول' : 'Sign in'}
          </h1>
          <p className="font-body text-body-sm text-on-surface-variant">
            {lang === 'ar'
              ? 'أدخل بيانات المستخدم المعتمدة. اختيار الحساب من الواجهة لم يعد إثبات هوية.'
              : 'Use your authorized credentials. The account picker is not identity.'}
          </p>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">{lang === 'ar' ? 'اسم المستخدم' : 'Username'}</span>
            <input
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              className="px-3 py-2 rounded border border-outline-variant bg-surface-container-low font-body text-body-md"
              autoComplete="username"
              required
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm">{lang === 'ar' ? 'كلمة المرور' : 'Password'}</span>
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="px-3 py-2 rounded border border-outline-variant bg-surface-container-low font-body text-body-md"
              autoComplete="current-password"
              required
            />
          </label>
          {error ? <p className="font-body text-body-sm text-danger">{error}</p> : null}
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 rounded bg-primary text-on-primary font-label text-label-md disabled:opacity-60"
          >
            {busy
              ? lang === 'ar'
                ? 'جاري الدخول...'
                : 'Signing in...'
              : lang === 'ar'
                ? 'دخول'
                : 'Sign in'}
          </button>
        </form>
      </div>
      <DyarFooter />
    </div>
  );
}
