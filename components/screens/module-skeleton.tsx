'use client';

import { Page, Skeleton, Stack, Surface } from '@/components/ui';

export function ModuleSkeleton({ cards = 6 }: { cards?: number }) {
  return (
    <Page>
      <Stack gap="md">
        <div className="flex items-center gap-3">
          <span className="dyar-spinner" aria-hidden="true" />
          <Skeleton className="h-8 w-48" />
        </div>
        <Skeleton className="h-4 w-2/3" />
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
          {Array.from({ length: cards }, (_, index) => (
            <Surface key={index} padding="sm">
              <Skeleton className="h-3 w-16 mb-2" />
              <Skeleton className="h-7 w-12" />
            </Surface>
          ))}
        </div>
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-40 w-full" />
      </Stack>
    </Page>
  );
}

export function AuthSplash({ message }: { message: string }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background text-on-background">
      <div className="flex flex-col items-center gap-4">
        <span className="dyar-spinner" aria-hidden="true" />
        <p className="font-body text-body-lg" suppressHydrationWarning>
          {message}
        </p>
        <div className="w-64 flex flex-col gap-2">
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-5/6" />
        </div>
      </div>
    </div>
  );
}
