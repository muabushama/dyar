function configuredApiOrigin(): string {
  const explicit = process.env.NEXT_PUBLIC_API_URL || '';
  if (explicit) return explicit.replace(/\/$/, '');
  if (process.env.NODE_ENV === 'production') return '';
  return 'http://localhost:4000';
}

function isLoopbackHost(host: string): boolean {
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

/**
 * Loopback: Express `:4000` (or NEXT_PUBLIC_API_URL).
 * LAN / advertised Network URL: same-origin Next `/api` so phones do not need port 4000.
 * Production keeps same-origin `/api` when NEXT_PUBLIC_API_URL is empty.
 */
export function resolveApiOrigin(location: { hostname: string } | undefined = typeof window === 'undefined' ? undefined : window.location): string {
  if (location?.hostname && !isLoopbackHost(location.hostname)) {
    return '';
  }
  return configuredApiOrigin();
}
