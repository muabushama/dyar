interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;

function consume(key: string, max = MAX_ATTEMPTS): boolean {
  const now = Date.now();
  const current = buckets.get(key);
  if (!current || current.resetAt < now) {
    buckets.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return true;
  }
  if (current.count >= max) return false;
  current.count += 1;
  return true;
}

export function consumeLoginAttempt(key: string): boolean {
  return consume(`login:${key}`);
}

export function consumePasswordResetAttempt(key: string): boolean {
  return consume(`reset:${key}`, 5);
}
