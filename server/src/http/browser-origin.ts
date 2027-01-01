function listedOrigins(env: NodeJS.ProcessEnv): string[] {
  return (env.CORS_ORIGIN || 'http://localhost:3000,http://localhost:3001')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
}

function isLoopbackHost(host: string): boolean {
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

function isPrivateIpv4(host: string): boolean {
  const match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) return false;
  const octets = match.slice(1).map(Number);
  if (octets.some((part) => part > 255)) return false;
  const [a, b] = octets;
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

function isDevUiOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    const port = url.port || (url.protocol === 'https:' ? '443' : '80');
    if (port !== '3000' && port !== '3001') return false;
    return isLoopbackHost(url.hostname) || isPrivateIpv4(url.hostname);
  } catch {
    return false;
  }
}

/** Cookie CSRF / CORS allowlist. Production stays on CORS_ORIGIN only. */
export function isAllowedBrowserOrigin(origin: string, env: NodeJS.ProcessEnv = process.env): boolean {
  if (!origin) return false;
  if (listedOrigins(env).includes(origin)) return true;
  if (env.NODE_ENV === 'production') return false;
  return isDevUiOrigin(origin);
}
