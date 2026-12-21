export const AUTHORIZED_PROJECT_REF = 'jhifebtucmakeugwophu';
export const RETIRED_PROJECT_REF = 'scscsyshotnwjnunoswa';
const PROJECT_REF_RE = /^[a-z0-9]{20}$/;

export interface DatabaseTarget {
  host: string;
  port: number;
  database: string;
  user: string;
  sslmode: string | null;
  projectRef: string | null;
  isAuthorized: boolean;
  isRetired: boolean;
  isIcheck: boolean;
}

function extractProjectRef(user: string, host: string): string | null {
  const userMatch = user.toLowerCase().match(/\.([a-z0-9]{20})$/);
  if (userMatch && PROJECT_REF_RE.test(userMatch[1])) return userMatch[1];
  const hostMatch = host.toLowerCase().match(/^db\.([a-z0-9]{20})\.supabase\.co$/);
  if (hostMatch && PROJECT_REF_RE.test(hostMatch[1])) return hostMatch[1];
  return null;
}

export function describeDatabaseUrl(raw: string): DatabaseTarget {
  const parsed = new URL(raw);
  const user = decodeURIComponent(parsed.username);
  const host = parsed.hostname.toLowerCase();
  const projectRef = extractProjectRef(user, host);
  return {
    host: parsed.hostname,
    port: Number(parsed.port) || 5432,
    database: parsed.pathname.replace(/^\//, '') || 'postgres',
    user,
    sslmode: parsed.searchParams.get('sslmode'),
    projectRef,
    isAuthorized: projectRef === AUTHORIZED_PROJECT_REF,
    isRetired: projectRef === RETIRED_PROJECT_REF,
    isIcheck: user.toLowerCase().includes('icheck') || host.includes('icheck'),
  };
}

export function assertAuthorizedDatabaseUrl(raw: string): DatabaseTarget {
  const meta = describeDatabaseUrl(raw);
  if (meta.isIcheck) {
    throw new Error('Refusing connection: icheck is not the DYAR database.');
  }
  if (meta.isRetired) {
    throw new Error(
      `Refusing connection: retired project ${RETIRED_PROJECT_REF} must no longer be used.`
    );
  }
  if (!meta.isAuthorized) {
    throw new Error(
      `Refusing connection: expected DYAR project ${AUTHORIZED_PROJECT_REF}.`
    );
  }
  return meta;
}
