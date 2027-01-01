'use client';

import { useState } from 'react';
import { DyarLogo } from '@/components/dyar-logo';
import { DyarFooter } from '@/components/dyar-footer';
import { ThemeSwitcher } from '@/components/theme-switcher';
import { Button, Cluster, ErrorState, Page, Stack, Surface, TextField } from '@/components/ui';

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
    <Page className="min-h-screen bg-background text-on-background gap-0">
      <div className="flex-1 flex items-center justify-center p-6">
        <Surface padding="lg" className="w-full max-w-md">
          <form
            className="flex flex-col gap-4"
            autoComplete="off"
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              const nextUsername = String(data.get('username') || username).trim();
              const nextPassword = String(data.get('password') || password);
              void onSubmit(nextUsername, nextPassword);
            }}
          >
            <Cluster className="justify-end">
              <ThemeSwitcher lang={lang} compact />
              <Button variant="ghost" size="sm" onClick={onToggleLang}>
                {lang === 'ar' ? 'EN' : 'عربي'}
              </Button>
            </Cluster>
            <div className="flex justify-center py-1">
              <DyarLogo size="hero" />
            </div>
            <Stack gap="sm">
              <h1 className="font-headline text-headline-md text-on-surface">
                {lang === 'ar' ? 'تسجيل الدخول' : 'Sign in'}
              </h1>
              <p className="font-body text-body-sm text-on-surface-variant">
                {lang === 'ar'
                  ? 'أدخل بيانات المستخدم المعتمدة. اختيار الحساب من الواجهة لم يعد إثبات هوية.'
                  : 'Use your authorized credentials. The account picker is not identity.'}
              </p>
            </Stack>
            <TextField
              name="username"
              label={lang === 'ar' ? 'اسم المستخدم' : 'Username'}
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              autoComplete="username"
              required
              dir="ltr"
              data-lpignore="true"
              data-1p-ignore="true"
            />
            <TextField
              name="password"
              label={lang === 'ar' ? 'كلمة المرور' : 'Password'}
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="off"
              required
              dir="ltr"
              data-lpignore="true"
              data-1p-ignore="true"
            />
            {error ? <ErrorState message={error} /> : null}
            <Button type="submit" disabled={busy}>
              {busy
                ? lang === 'ar'
                  ? 'جاري الدخول...'
                  : 'Signing in...'
                : lang === 'ar'
                  ? 'دخول'
                  : 'Sign in'}
            </Button>
          </form>
        </Surface>
      </div>
      <DyarFooter />
    </Page>
  );
}
