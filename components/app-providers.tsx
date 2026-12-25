'use client';

import { ThemeProvider } from '@/components/theme-provider';
import { DyarProvider } from '@/lib/dyar-context';

export function AppProviders({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <DyarProvider>{children}</DyarProvider>
    </ThemeProvider>
  );
}
