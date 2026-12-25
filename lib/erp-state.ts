import type { ModuleId } from './dyar-types';

/** Modules that already have dedicated list/detail APIs and must not wait on GET /api/state. */
export const OWN_API_MODULES: readonly ModuleId[] = ['sales', 'admin', 'projects', 'settings', 'tech', 'quotes'];

export function moduleNeedsErpState(module: ModuleId): boolean {
  return !OWN_API_MODULES.includes(module);
}

export function isAbortError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  return (error as { name?: string }).name === 'AbortError';
}
