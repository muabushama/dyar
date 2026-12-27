/**
 * Isolated-only Playwright upload check. Uses setInputFiles.
 * Requires DYAR_ISOLATED_TEST_DATABASE=1 and env credentials — no machine-specific paths.
 */
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assertIsolatedLiveIdentity } from '../src/sync/isolated-identity.ts';

if (process.env.DYAR_ISOLATED_TEST_DATABASE !== '1') {
  throw new Error('Refusing Playwright uploads outside isolated tests. Set DYAR_ISOLATED_TEST_DATABASE=1.');
}

const username = process.env.DYAR_E2E_USERNAME?.trim();
const password = process.env.DYAR_E2E_PASSWORD?.trim();
const projectId = process.env.DYAR_E2E_PROJECT_ID?.trim();
const base = process.env.DYAR_E2E_BASE || 'http://127.0.0.1:3000';
const api = process.env.DYAR_E2E_API || 'http://127.0.0.1:4000';
if (!username || !password) throw new Error('Set DYAR_E2E_USERNAME and DYAR_E2E_PASSWORD');
if (!projectId) throw new Error('Set DYAR_E2E_PROJECT_ID to an isolated test project');

const healthRes = await fetch(`${api}/health`);
const health = (await healthRes.json()) as {
  isolated?: { db_name?: string; db_user?: string; server_addr?: string | null };
};
if (!health.isolated) {
  throw new Error('Refusing Playwright uploads: API is not in isolated runtime mode.');
}
assertIsolatedLiveIdentity(health.isolated);

const require = createRequire(process.env.PLAYWRIGHT_NODE_PATH || import.meta.url);
const { chromium } = require('playwright');

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwADhQGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);
const pngPath = path.join(os.tmpdir(), `dyar-e2e-upload-${Date.now()}.png`);
writeFileSync(pngPath, PNG);

const browser = await chromium.launch({
  headless: true,
  channel: process.env.DYAR_E2E_BROWSER_CHANNEL || 'chrome',
});
const context = await browser.newContext({ acceptDownloads: true });
const page = await context.newPage();
await context.route('**/api/**', async (route) => {
  const url = new URL(route.request().url());
  const dest = `${api}${url.pathname}${url.search}`;
  const response = await route.fetch({ url: dest });
  await route.fulfill({ response });
});
let sessionToken = '';

async function login() {
  page.on('request', (req) => {
    const header = req.headers().authorization;
    if (header && header.toLowerCase().startsWith('bearer ')) {
      sessionToken = header.slice(7).trim();
    }
  });
  await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
  const userField = page.locator('input[autocomplete="username"]');
  await userField.waitFor({ state: 'visible', timeout: 20000 });
  await userField.fill(username);
  await page.locator('input[type="password"]').fill(password);
  await page.getByRole('button', { name: /دخول|Sign in/i }).click();
  await page.waitForSelector('nav[aria-label="Main Navigation"]', { timeout: 25000 });
  await page.goto(`${base}/tech/surveys`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
}

await login();

if (!sessionToken) throw new Error('No bearer token observed after login');
const frontendHealth = (await page.evaluate(async () => {
  const res = await fetch('/api/health');
  return res.json();
})) as { isolated?: { db_name?: string; db_user?: string; server_addr?: string | null } };
if (!frontendHealth.isolated) {
  throw new Error('Refusing Playwright uploads: frontend /api is not the isolated backend.');
}
assertIsolatedLiveIdentity(frontendHealth.isolated);
if (frontendHealth.isolated.db_name !== health.isolated.db_name || frontendHealth.isolated.db_user !== health.isolated.db_user) {
  throw new Error('Refusing Playwright uploads: frontend /api identity does not match the verified isolated API.');
}
const seeded = await page.evaluate(
  async ({ token, projectId: pid }) => {
    const auth = { Authorization: `Bearer ${token}`, 'content-type': 'application/json' };
    const meRes = await fetch('/api/auth/me', { headers: { Authorization: `Bearer ${token}` } });
    const me = await meRes.json().catch(() => ({}));
    const userId = me.user?.id || me.id;
    const when = new Date(Date.now() + 86400000).toISOString();
    const surveyRes = await fetch('/api/tech/surveys', {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ projectId: pid, engineerUserId: userId, scheduledAt: when, notes: 'phase5 upload' }),
    });
    const survey = await surveyRes.json();
    const drawingRes = await fetch('/api/tech/drawings', {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ projectId: pid, title: 'phase5 upload drawing', drawingKind: '2d' }),
    });
    const drawing = await drawingRes.json();
    const drawingId = drawing.id || drawing.drawing?.id || drawing.code;
    const approveBare = await fetch(`/api/tech/drawings/${encodeURIComponent(drawingId)}/review`, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ action: 'approve' }),
    });
    return {
      meStatus: meRes.status,
      surveyStatus: surveyRes.status,
      surveyId: survey.id || survey.code,
      surveyCode: survey.code,
      drawingStatus: drawingRes.status,
      drawingId,
      drawingCode: drawing.code,
      approveBare: approveBare.status,
    };
  },
  { token: sessionToken, projectId }
);
if (seeded.surveyStatus >= 400) throw new Error(`Could not seed survey ${seeded.surveyStatus} me=${seeded.meStatus}`);
if (seeded.drawingStatus >= 400) throw new Error(`Could not seed drawing ${seeded.drawingStatus}`);
if (seeded.approveBare === 200) throw new Error('Drawing approval without a document was allowed');
if (seeded.approveBare !== 400) throw new Error(`Unexpected approve-without-file status ${seeded.approveBare}`);

const surveyKey = seeded.surveyCode || seeded.surveyId;
await page.goto(`${base}/tech/surveys/${surveyKey}`, { waitUntil: 'domcontentloaded' });
const surveyInput = page.locator('input[type="file"]').first();
await surveyInput.waitFor({ state: 'attached', timeout: 20000 });
await surveyInput.setInputFiles(pngPath);
await page.waitForTimeout(2000);

const surveyJson = await page.evaluate(
  async ({ id, token }) => {
    const res = await fetch(`/api/tech/surveys/${id}`, { headers: { Authorization: `Bearer ${token}` } });
    return { status: res.status, body: await res.json() };
  },
  { id: surveyKey, token: sessionToken }
);
if (surveyJson.status !== 200) throw new Error(`Survey GET ${surveyJson.status}`);
const surveyDocs = (surveyJson.body.documents || []) as Array<{ file_id: string }>;
if (!surveyDocs.length) throw new Error('Survey has no persisted documents');
const surveyFileId = surveyDocs[surveyDocs.length - 1].file_id;
const surveyDl = await page.evaluate(
  async ({ id, token }) => {
    const res = await fetch(`/api/tech/files/${id}`, { headers: { Authorization: `Bearer ${token}` } });
    const buf = new Uint8Array(await res.arrayBuffer());
    return { status: res.status, png: buf[0] === 0x89 };
  },
  { id: surveyFileId, token: sessionToken }
);
if (surveyDl.status !== 200 || !surveyDl.png) throw new Error(`Authorized survey download failed ${surveyDl.status}`);

const anon = await fetch(`${api}/api/tech/files/${surveyFileId}`);
if (anon.status === 200) throw new Error('Unauthenticated survey download was allowed');

const drawingKey = seeded.drawingCode || seeded.drawingId;
await page.goto(`${base}/tech/drawings/${drawingKey}`, { waitUntil: 'domcontentloaded' });
const drawingInput = page.locator('input[type="file"]').first();
await drawingInput.waitFor({ state: 'attached', timeout: 20000 });
await drawingInput.setInputFiles(pngPath);
await page.waitForTimeout(2500);
const drawingJson = await page.evaluate(
  async ({ id, token }) => {
    const res = await fetch(`/api/tech/drawings/${id}`, { headers: { Authorization: `Bearer ${token}` } });
    return { status: res.status, body: await res.json() };
  },
  { id: drawingKey, token: sessionToken }
);
if (drawingJson.status !== 200) throw new Error(`Drawing GET ${drawingJson.status}`);
const payload = drawingJson.body as { drawing?: { file_id?: string }; revisions?: Array<{ file_id?: string }> };
const drawingFileId = payload.drawing?.file_id || payload.revisions?.at(-1)?.file_id;
if (!drawingFileId) throw new Error('Drawing upload did not persist a file id');
const drawingDl = await page.evaluate(
  async ({ id, token }) => {
    const res = await fetch(`/api/tech/files/${id}`, { headers: { Authorization: `Bearer ${token}` } });
    const buf = new Uint8Array(await res.arrayBuffer());
    return { status: res.status, png: buf[0] === 0x89 };
  },
  { id: String(drawingFileId), token: sessionToken }
);
if (drawingDl.status !== 200 || !drawingDl.png) throw new Error(`Authorized drawing download failed ${drawingDl.status}`);
const anonDraw = await fetch(`${api}/api/tech/files/${drawingFileId}`);
if (anonDraw.status === 200) throw new Error('Unauthenticated drawing download was allowed');

await browser.close();
console.log('playwright uploads passed');
