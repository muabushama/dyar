/**
 * Standalone Playwright upload check against the preserved CUS-0010 workspace.
 * Uses setInputFiles. Does not recreate the commercial workflow.
 */
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const require = createRequire(path.resolve('server/tmp/pw-node/package.json'));
const { chromium } = require('playwright');

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwADhQGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);
const loginFile = 'C:\\Minee\\Projects\\dyar-local-postgres\\admin-login.txt';
const raw = readFileSync(loginFile, 'utf8').replace(/\\n/g, '\n').replace(/\\r/g, '');
const fields: Record<string, string> = {};
for (const line of raw.split(/\r?\n/)) {
  const idx = line.indexOf('=');
  if (idx > 0) fields[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
}
const username = fields.username;
const password = fields.password;
if (!username || !password) throw new Error('admin login file missing fields');

const pngPath = path.resolve('server/tmp/e2e-upload.png');
writeFileSync(pngPath, PNG);

const browser = await chromium.launch({ headless: true, channel: 'chrome' });
const context = await browser.newContext({ acceptDownloads: true });
const page = await context.newPage();
const api = 'http://localhost:4000';
let sessionToken = '';

async function login() {
  page.on('request', (req) => {
    const header = req.headers().authorization;
    if (header && header.toLowerCase().startsWith('bearer ')) {
      sessionToken = header.slice(7).trim();
    }
  });
  await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' });
  const userField = page.locator('input[autocomplete="username"]');
  await userField.waitFor({ state: 'visible', timeout: 20000 });
  await userField.fill(username);
  await page.locator('input[type="password"]').fill(password);
  await page.getByRole('button', { name: 'دخول' }).click();
  try {
    await page.waitForSelector('nav[aria-label="Main Navigation"]', { timeout: 25000 });
  } catch (error) {
    await page.screenshot({ path: 'server/tmp/pw-login-fail.png', fullPage: true });
    const text = (await page.locator('body').innerText()).slice(0, 400);
    throw new Error(`login UI failed: ${text}`);
  }
  await page.goto('http://localhost:3000/tech/surveys', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
}

await login();

if (!sessionToken) throw new Error('No bearer token observed after login');
const seeded = await page.evaluate(async (token: string) => {
  const auth = { Authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  const meRes = await fetch('/api/auth/me', { headers: { Authorization: `Bearer ${token}` } });
  const me = await meRes.json().catch(() => ({}));
  const userId = me.user?.id || me.id;
  const existing = await fetch('/api/tech/surveys/SRV-007', { headers: { Authorization: `Bearer ${token}` } });
  const surveyBody = await existing.json();
  const projectId = surveyBody.project_id || surveyBody.projectId || surveyBody.project_uid;
  const when = new Date(Date.now() + 86400000).toISOString();
  const surveyRes = await fetch('/api/tech/surveys', {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ projectId, engineerUserId: userId, scheduledAt: when, notes: 'phase5 upload' }),
  });
  const survey = await surveyRes.json();
  const drawingRes = await fetch('/api/tech/drawings', {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ projectId, title: 'phase5 upload drawing', drawingKind: '2d' }),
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
    hasUserId: Boolean(userId),
    projectId,
    surveyStatus: surveyRes.status,
    surveyId: survey.id || survey.code,
    surveyCode: survey.code,
    drawingStatus: drawingRes.status,
    drawingId,
    drawingCode: drawing.code,
    approveBare: approveBare.status,
    approveBody: await approveBare.text(),
  };
}, sessionToken);
if (seeded.surveyStatus >= 400) {
  throw new Error(
    `Could not seed survey ${seeded.surveyStatus} me=${seeded.meStatus} user=${seeded.hasUserId}`
  );
}
if (seeded.drawingStatus >= 400) throw new Error(`Could not seed drawing ${seeded.drawingStatus}`);
if (seeded.approveBare === 200) throw new Error('Drawing approval without a document was allowed');
if (seeded.approveBare !== 400) throw new Error(`Unexpected approve-without-file status ${seeded.approveBare}`);

const surveyKey = seeded.surveyCode || seeded.surveyId;
await page.goto(`http://localhost:3000/tech/surveys/${surveyKey}`, { waitUntil: 'domcontentloaded' });
const surveyInput = page.locator('input[type="file"]').first();
await surveyInput.waitFor({ state: 'attached', timeout: 20000 });
await surveyInput.setInputFiles(pngPath);
await page.waitForTimeout(2000);
const surveyText = await page.locator('body').innerText();
if (!/e2e-upload|png|تم إرفاق|Attachment|تنزيل|Download/i.test(surveyText)) {
  throw new Error('Survey upload did not persist in the UI');
}

const surveyJson = await page.evaluate(async ({ id, token }) => {
  const res = await fetch(`/api/tech/surveys/${id}`, { headers: { Authorization: `Bearer ${token}` } });
  return { status: res.status, body: await res.json() };
}, { id: surveyKey, token: sessionToken });
if (surveyJson.status !== 200) throw new Error(`Survey GET ${surveyJson.status}`);
const surveyDocs = (surveyJson.body.documents || []) as Array<{ file_id: string }>;
if (!surveyDocs.length) throw new Error('Survey has no persisted documents');
const surveyFileId = surveyDocs[surveyDocs.length - 1].file_id;
const surveyDl = await page.evaluate(async ({ id, token }) => {
  const res = await fetch(`/api/tech/files/${id}`, { headers: { Authorization: `Bearer ${token}` } });
  const buf = new Uint8Array(await res.arrayBuffer());
  return { status: res.status, mime: res.headers.get('content-type'), size: buf.length, png: buf[0] === 0x89 };
}, { id: surveyFileId, token: sessionToken });
if (surveyDl.status !== 200 || !surveyDl.png) throw new Error(`Authorized survey download failed ${surveyDl.status}`);

const anon = await fetch(`${api}/api/tech/files/${surveyFileId}`);
if (anon.status === 200) throw new Error('Unauthenticated survey download was allowed');

const drawingKey = seeded.drawingCode || seeded.drawingId;
await page.goto(`http://localhost:3000/tech/drawings/${drawingKey}`, { waitUntil: 'domcontentloaded' });
const drawingInput = page.locator('input[type="file"]').first();
await drawingInput.waitFor({ state: 'attached', timeout: 20000 });
await drawingInput.setInputFiles(pngPath);
await page.waitForTimeout(2500);
const drawingJson = await page.evaluate(async ({ id, token }) => {
  const res = await fetch(`/api/tech/drawings/${id}`, { headers: { Authorization: `Bearer ${token}` } });
  return { status: res.status, body: await res.json() };
}, { id: drawingKey, token: sessionToken });
if (drawingJson.status !== 200) throw new Error(`Drawing GET ${drawingJson.status}`);
const payload = drawingJson.body as {
  file_id?: string;
  drawing?: { file_id?: string };
  revisions?: Array<{ file_id?: string }>;
};
const drawingFileId =
  payload.file_id ||
  payload.drawing?.file_id ||
  payload.revisions?.at(-1)?.file_id;
if (!drawingFileId) {
  const text = JSON.stringify(drawingJson.body).slice(0, 500);
  throw new Error(`Drawing upload did not persist a file id: ${text}`);
}
const drawingDl = await page.evaluate(async ({ id, token }) => {
  const res = await fetch(`/api/tech/files/${id}`, { headers: { Authorization: `Bearer ${token}` } });
  const buf = new Uint8Array(await res.arrayBuffer());
  return { status: res.status, png: buf[0] === 0x89 };
}, { id: String(drawingFileId), token: sessionToken });
if (drawingDl.status !== 200 || !drawingDl.png) throw new Error(`Authorized drawing download failed ${drawingDl.status}`);
const anonDraw = await fetch(`${api}/api/tech/files/${drawingFileId}`);
if (anonDraw.status === 200) throw new Error('Unauthenticated drawing download was allowed');

await browser.close();
console.log('playwright uploads passed');
