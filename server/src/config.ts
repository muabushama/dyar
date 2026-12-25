import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTrustProxy } from './http/client-ip.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const SERVER_ENV_PATH = path.resolve(here, '../.env');
dotenv.config({ path: SERVER_ENV_PATH });

function optional(name: string): string {
  return process.env[name] || '';
}

function apiPort(): number {
  if (process.env.DYAR_API_PORT) {
    return Number(process.env.DYAR_API_PORT);
  }
  if (process.env.NEXT_RUNTIME) {
    return 4000;
  }
  return Number(process.env.PORT) || 4000;
}

export const config = {
  port: apiPort(),
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:3000,http://localhost:3001',
  trustProxy: parseTrustProxy(process.env.DYAR_TRUST_PROXY),
  databaseMigrationUrl: optional('DATABASE_MIGRATION_URL') || optional('DATABASE_URL'),
  databaseRuntimeUrl: optional('DATABASE_RUNTIME_URL'),
  runtimePassword: optional('DYAR_RUNTIME_PASSWORD'),
  bootstrapAdminPassword: optional('DYAR_BOOTSTRAP_ADMIN_PASSWORD'),
  fileStorageDir: optional('DYAR_FILE_STORAGE_DIR'),
  fileMaxBytes: optional('DYAR_FILE_MAX_BYTES'),
  fileInfraMaxBytes: optional('DYAR_FILE_INFRA_MAX_BYTES'),
};

export function reloadEnv(): void {
  dotenv.config({ path: SERVER_ENV_PATH, override: true });
  config.databaseMigrationUrl = process.env.DATABASE_MIGRATION_URL || process.env.DATABASE_URL || '';
  config.databaseRuntimeUrl = process.env.DATABASE_RUNTIME_URL || '';
  config.runtimePassword = process.env.DYAR_RUNTIME_PASSWORD || '';
  config.bootstrapAdminPassword = process.env.DYAR_BOOTSTRAP_ADMIN_PASSWORD || '';
  config.fileStorageDir = process.env.DYAR_FILE_STORAGE_DIR || '';
  config.fileMaxBytes = process.env.DYAR_FILE_MAX_BYTES || '';
  config.fileInfraMaxBytes = process.env.DYAR_FILE_INFRA_MAX_BYTES || '';
}
