'use client';

import { useEffect, useState } from 'react';
import { requestVisibleReconcile, subscribeSyncStatus, type SyncConnectionState } from '@/lib/sync/coordinator';

export function SyncConnectionDot() {
  const [state, setState] = useState<SyncConnectionState>('idle');
  useEffect(() => subscribeSyncStatus(setState), []);
  if (state === 'needsRefresh') {
    const ar = typeof document !== 'undefined' && document.documentElement.lang === 'ar';
    return (
      <button
        type="button"
        className="font-label text-label-sm text-primary"
        onClick={() => requestVisibleReconcile()}
      >
        {ar ? 'تحديث البيانات' : 'Refresh data'}
      </button>
    );
  }
  if (state !== 'connected') return null;
  return (
    <span
      className="inline-flex h-2 w-2 rounded-full bg-success"
      title="Live"
      aria-label="Live"
    />
  );
}
