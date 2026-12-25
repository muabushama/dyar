import { familiesFromPath } from './families.js';
import type { SyncChange } from './families.js';

type Listener = (change: SyncChange) => void;

const listeners = new Set<Listener>();

export function publishSyncChange(change: SyncChange): void {
  listeners.forEach((listener) => listener(change));
}

export function subscribeSyncChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function publishFromHttpPath(path: string, status: number, method: string): void {
  if (status >= 400) return;
  const verb = method.toUpperCase();
  if (verb === 'GET' || verb === 'HEAD' || verb === 'OPTIONS') return;
  if (!path.startsWith('/api/')) return;
  publishSyncChange({
    families: familiesFromPath(path),
    revision: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    visibility: 'all',
  });
}
