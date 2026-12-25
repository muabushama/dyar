import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';
import { badRequest, failedDependency, notFound } from '../errors.js';

const SAFE_NAME = /[^a-zA-Z0-9._-]+/g;
const BLOCKED_EXT = new Set([
  'exe',
  'dll',
  'bat',
  'cmd',
  'com',
  'msi',
  'scr',
  'ps1',
  'sh',
  'bash',
  'js',
  'mjs',
  'cjs',
  'php',
  'html',
  'htm',
  'svg',
]);

const PREVIEWABLE = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf']);
const SNIFFED = new Set([...PREVIEWABLE, 'application/acad']);

function sniffMime(buf: Buffer): string {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf.length >= 4 && buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) return 'image/gif';
  if (buf.length >= 12 && buf.slice(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  if (buf.length >= 5 && buf.slice(0, 5).toString('ascii') === '%PDF-') return 'application/pdf';
  if (buf.length >= 6 && buf.slice(0, 6).toString('ascii') === 'AC1024') return 'application/acad';
  return 'application/octet-stream';
}

function extensionOf(name: string): string {
  return path.extname(name).replace(/^\./, '').toLowerCase();
}

export function isPreviewableMime(mime: string): boolean {
  return PREVIEWABLE.has(mime);
}

export function resolveStorageRoot(): string {
  const configured = (config.fileStorageDir || '').trim();
  if (!configured) {
    throw failedDependency(
      'File storage is not configured. Set DYAR_FILE_STORAGE_DIR to a persistent directory outside the application release path.'
    );
  }
  const resolved = path.resolve(configured);
  const appRoot = path.resolve(process.cwd());
  const rel = path.relative(appRoot, resolved);
  const insideRelease = rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  if (insideRelease) {
    throw failedDependency('DYAR_FILE_STORAGE_DIR must be outside the application release directory.');
  }
  if (!path.isAbsolute(resolved)) {
    throw failedDependency('DYAR_FILE_STORAGE_DIR must be an absolute path.');
  }
  return resolved;
}

export function maxUploadBytes(): number {
  const raw = (config.fileMaxBytes || '').trim();
  if (!raw) {
    throw failedDependency('Set DYAR_FILE_MAX_BYTES before accepting uploads. No implicit size cap is assumed.');
  }
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1) throw badRequest('Invalid DYAR_FILE_MAX_BYTES');
  return Math.floor(n);
}

export function infraUploadBytes(): number {
  const raw = (config.fileInfraMaxBytes || '').trim();
  if (!raw) return maxUploadBytes();
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1) throw badRequest('Invalid DYAR_FILE_INFRA_MAX_BYTES');
  return Math.floor(n);
}

/** Approved app cap capped by infrastructure (reverse proxy / Express raw parser). */
export function effectiveUploadBytes(): number {
  return Math.min(maxUploadBytes(), infraUploadBytes());
}

export async function storeAuthorizedFile(input: {
  originalName: string;
  declaredMime: string;
  body: Buffer;
}): Promise<{ storageKey: string; mimeType: string; byteSize: number; sha256: string; originalName: string; absolutePath: string }> {
  const max = effectiveUploadBytes();
  if (input.body.length > max) throw badRequest('File exceeds configured maximum size');
  const originalName = path.basename(input.originalName).replace(SAFE_NAME, '_').slice(0, 180) || 'file';
  const ext = extensionOf(originalName);
  if (BLOCKED_EXT.has(ext)) throw badRequest('Executable or script uploads are not allowed');
  const mimeType = sniffMime(input.body);
  void input.declaredMime;
  if (mimeType === 'image/svg+xml' || mimeType === 'text/html') throw badRequest('Unsupported file type');
  if (mimeType === 'application/octet-stream' && SNIFFED.size && ext === 'svg') throw badRequest('Unsupported file type');
  const root = resolveStorageRoot();
  const sha256 = createHash('sha256').update(input.body).digest('hex');
  const key = `${new Date().toISOString().slice(0, 10)}/${randomUUID()}/${originalName}`;
  const abs = path.join(root, key);
  if (!abs.startsWith(root + path.sep) && abs !== root) throw badRequest('Invalid storage key');
  await mkdir(path.dirname(abs), { recursive: true });
  await writeFile(abs, input.body);
  return { storageKey: key, mimeType, byteSize: input.body.length, sha256, originalName, absolutePath: abs };
}

export async function discardStoredFile(absolutePath: string | undefined): Promise<void> {
  if (!absolutePath) return;
  await unlink(absolutePath).catch(() => undefined);
}

export function absoluteStoragePath(storageKey: string): string {
  const root = resolveStorageRoot();
  const abs = path.resolve(root, storageKey);
  if (!abs.startsWith(root + path.sep)) throw badRequest('Invalid storage key');
  return abs;
}

export function openStoredFile(storageKey: string) {
  const abs = absoluteStoragePath(storageKey);
  if (!existsSync(abs)) throw notFound('File', storageKey);
  return createReadStream(abs);
}
