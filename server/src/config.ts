import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(here, '../.env') });

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function apiPort(): number {
  if (process.env.DYAR_API_PORT) {
    return Number(process.env.DYAR_API_PORT);
  }
  // Next.js / Hostinger bind the public PORT. Keep the API on an internal port.
  if (process.env.NEXT_RUNTIME) {
    return 4000;
  }
  return Number(process.env.PORT) || 4000;
}

export const config = {
  port: apiPort(),
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:3000',
  apiSecret: required('DYAR_API_SECRET'),
  databaseUrl: required('DATABASE_URL'),
  databaseUrlPooler: process.env.DATABASE_URL_POOLER || process.env.DATABASE_POOLER_URL || '',
};
