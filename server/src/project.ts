export const AUTHORIZED_PROJECT_REF = 'jhifebtucmakeugwophu';
export const RETIRED_PROJECT_REF = 'scscsyshotnwjnunoswa';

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
  const fromUser = user.match(/\.([a-z0-9]{20})$/i)?.[1];
  if (fromUser) return fromUser.toLowerCase();
  const fromHost = host.match(/^db\.([a-z0-9]{20})\.supabase\.co$/i)?.[1];
  if (fromHost) return fromHost.toLowerCase();
  return null;
}

export function describeDatabaseUrl(raw: string): DatabaseTarget {
  const parsed = new URL(raw);
  const user = decodeURIComponent(parsed.username);
  const host = parsed.hostname;
  const combined = `${host} ${user}`.toLowerCase();
  const projectRef = extractProjectRef(user, host);
  return {
    host,
    port: Number(parsed.port) || 5432,
    database: parsed.pathname.replace(/^\//, '') || 'postgres',
    user,
    sslmode: parsed.searchParams.get('sslmode'),
    projectRef,
    isAuthorized: combined.includes(AUTHORIZED_PROJECT_REF) || projectRef === AUTHORIZED_PROJECT_REF,
    isRetired: combined.includes(RETIRED_PROJECT_REF) || projectRef === RETIRED_PROJECT_REF,
    isIcheck: combined.includes('icheck'),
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
