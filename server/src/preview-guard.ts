import { config } from './config.js';
import { failedDependency } from './errors.js';
import { describeDatabaseUrl } from './project.js';

export function isHostingerPreviewRuntime(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.DYAR_PREVIEW === '1' || env.DYAR_HOSTINGER_PREVIEW === '1') return true;
  const host = `${env.HOSTNAME || ''} ${env.HTTP_HOST || ''} ${env.VERCEL_URL || ''}`.toLowerCase();
  return host.includes('hostingersite.com') || host.includes('hostinger');
}

/** Preview must never mutate Technical Office data on the production project. */
export function assertTechMutationsAllowed(env: NodeJS.ProcessEnv = process.env): void {
  if (env.DYAR_TECH_MUTATIONS === 'off') {
    throw failedDependency('Technical Office writes are disabled in this environment.');
  }
  const runtime = (env.DATABASE_RUNTIME_URL || config.databaseRuntimeUrl || '').trim();
  if (!runtime) return;
  const meta = describeDatabaseUrl(runtime);
  if (isHostingerPreviewRuntime(env) && meta.isAuthorized) {
    throw failedDependency(
      'Technical Office writes are disabled on Hostinger preview against the production database.'
    );
  }
}
