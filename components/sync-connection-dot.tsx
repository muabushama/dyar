'use client';

import { useEffect, useState } from 'react';
import { subscribeSyncStatus, type SyncConnectionState } from '@/lib/sync/coordinator';

export function SyncConnectionDot() {
  const [state, setState] = useState<SyncConnectionState>('idle');
  useEffect(() => subscribeSyncStatus(setState), []);
  if (state !== 'connected') return null;
  return (
    <span
      className="inline-flex h-2 w-2 rounded-full bg-success"
      title="Live"
      aria-label="Live"
    />
  );
}
