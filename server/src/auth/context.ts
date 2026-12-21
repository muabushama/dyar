import { AsyncLocalStorage } from 'node:async_hooks';
import { unauthorized } from '../errors.js';
import type { AuthUser } from './types.js';

const storage = new AsyncLocalStorage<AuthUser>();

export function runWithUser(user: AuthUser, next: () => void): void {
  storage.run(user, next);
}

export function currentUser(): AuthUser {
  const user = storage.getStore();
  if (!user) throw unauthorized('Authentication required');
  return user;
}
