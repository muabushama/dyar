import dotenv from 'dotenv';
import { writeFileSync, readFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(here, '../.env') });

const base = 'http://localhost:4000';
const key = process.env.DYAR_API_SECRET;
if (!key) {
  console.error('Missing DYAR_API_SECRET');
  process.exit(1);
}

const results = [];

async function req(name, pathname, init = {}) {
  const res = await fetch(`${base}${pathname}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      'x-api-key': key,
      ...(init.headers || {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  const ok = res.ok;
  results.push({ name, status: res.status, ok });
  if (!ok) {
    console.error(`FAIL ${name} ${res.status}`, body);
  } else {
    console.log(`OK   ${name} ${res.status}`);
  }
  return { status: res.status, body, ok };
}

const health = await req('health', '/health');
if (!health.ok) process.exit(1);

const accounts = await req('list-accounts', '/api/accounts');
if (!Array.isArray(accounts.body) || accounts.body.length < 8) {
  console.error('FAIL expected 8 seeded accounts');
  process.exit(1);
}

const backup = await req('export-backup', '/api/backup');
if (backup.body?.version !== 1 || !backup.body?.state?.leads?.length) {
  console.error('FAIL backup payload');
  process.exit(1);
}
const backupPath = path.resolve(here, 'tmp-backup.json');
writeFileSync(backupPath, JSON.stringify(backup.body));
const leadCount = backup.body.state.leads.length;

const created = await req('create-account', '/api/accounts', {
  method: 'POST',
  body: JSON.stringify({
    username: 'qa.tester',
    password: 'Test@2026',
    arName: 'م. اختبار الجودة',
    enName: 'QA Tester',
    email: 'qa@dyar.eg',
    phone: '+20 100 000 0000',
    role: 'qc_mgr',
    modules: ['overview', 'qc', 'field', 'tasks'],
    initialsAr: 'ا.ج',
    initialsEn: 'QA',
  }),
});
const qa = (created.body || []).find((item) => item.username === 'qa.tester');
if (!qa) {
  console.error('FAIL created account missing');
  process.exit(1);
}

const patched = await req(`patch-account ${qa.id}`, `/api/accounts/${qa.id}`, {
  method: 'PATCH',
  body: JSON.stringify({
    modules: ['overview', 'qc', 'field', 'projects', 'tasks', 'settings'],
  }),
});
const patchedQa = (patched.body || []).find((item) => item.id === qa.id);
if (!patchedQa?.modules?.includes('settings') || !patchedQa?.modules?.includes('projects')) {
  console.error('FAIL patch modules');
  process.exit(1);
}

const wiped = await req('wipe-data', '/api/data/wipe', { method: 'POST' });
if ((wiped.body?.leads || []).length !== 0) {
  console.error('FAIL wipe did not clear leads');
  process.exit(1);
}
const afterWipeAccounts = await req('accounts-after-wipe', '/api/accounts');
if ((afterWipeAccounts.body || []).length < 9) {
  console.error('FAIL wipe removed accounts');
  process.exit(1);
}

await req(`delete-account ${qa.id}`, `/api/accounts/${qa.id}`, { method: 'DELETE' });
const remaining = await req('accounts-after-delete', '/api/accounts');
if ((remaining.body || []).some((item) => item.username === 'qa.tester')) {
  console.error('FAIL account still present');
  process.exit(1);
}

const imported = await req('import-backup', '/api/backup/import', {
  method: 'POST',
  body: readFileSync(backupPath, 'utf8'),
});
if ((imported.body?.leads || []).length !== leadCount) {
  console.error('FAIL import did not restore leads', imported.body?.leads?.length, leadCount);
  process.exit(1);
}

const reset = await req('reset-demo', '/api/reset-demo', { method: 'POST' });
if ((reset.body?.leads || []).length < 5) {
  console.error('FAIL reset-demo');
  process.exit(1);
}

unlinkSync(backupPath);
console.log('SMOKE_PASS', results.filter((item) => item.ok).length, '/', results.length);
