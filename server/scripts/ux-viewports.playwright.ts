/**
 * Representative viewport capture. Isolated loopback only.
 * Does not claim untested lang/theme combinations passed.
 */
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

if (process.env.DYAR_ISOLATED_TEST_DATABASE !== '1') {
  throw new Error('Refusing Playwright UX capture outside isolated tests.');
}

const username = process.env.DYAR_E2E_USERNAME?.trim();
const password = process.env.DYAR_E2E_PASSWORD?.trim();
const base = process.env.DYAR_E2E_BASE || 'http://localhost:3000';
const api = process.env.DYAR_E2E_API || 'http://localhost:4000';
if (!username || !password) throw new Error('Set DYAR_E2E_USERNAME and DYAR_E2E_PASSWORD');

const healthRes = await fetch(`${api}/health`);
const health = (await healthRes.json()) as { isolated?: unknown; database?: string };
if (!health.isolated && process.env.DYAR_E2E_ALLOW_LOCAL !== '1') {
  throw new Error('API is not in isolated runtime mode.');
}

const outDir = process.env.DYAR_UX_OUT || 'C:\\cursor\\stores\\self\\ux-batch';
mkdirSync(outDir, { recursive: true });

const require = createRequire(process.env.PLAYWRIGHT_NODE_PATH || import.meta.url);
const { chromium } = require('playwright');

const cases = [
  { w: 1920, h: 1080, lang: 'ar', theme: 'light' },
  { w: 1366, h: 768, lang: 'ar', theme: 'dark' },
  { w: 1280, h: 800, lang: 'en', theme: 'light' },
  { w: 768, h: 1024, lang: 'ar', theme: 'light' },
  { w: 390, h: 844, lang: 'ar', theme: 'dark' },
  { w: 360, h: 800, lang: 'en', theme: 'light' },
] as const;

const routes = [
  { path: '/', name: 'dashboard' },
  { path: '/sales', name: 'crm' },
  { path: '/reports', name: 'reports' },
  { path: '/tech/boq', name: 'boq' },
  { path: '/quotes', name: 'quotes' },
];

const sessionRes = await fetch(`${api}/api/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ username, password }),
});
const sessionBody = (await sessionRes.json()) as { token?: string; error?: string };
if (sessionRes.status !== 200 || !sessionBody.token) {
  throw new Error(`API login failed: ${sessionRes.status} ${sessionBody.error || ''}`.trim());
}

const browser = await chromium.launch(
  process.env.DYAR_E2E_BROWSER_CHANNEL
    ? { headless: true, channel: process.env.DYAR_E2E_BROWSER_CHANNEL }
    : { headless: true }
);
const coverage: Array<Record<string, unknown>> = [];

async function openAuthedPage(context: { addCookies: Function }, page: { goto: Function; waitForSelector: Function; screenshot: Function; content: Function }) {
  await context.addCookies([
    {
      name: 'dyar_sid',
      value: sessionBody.token,
      url: base,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
  await page.goto(`${base}/`, { waitUntil: 'networkidle' });
  try {
    await page.waitForSelector('nav[aria-label="Main Navigation"]', { timeout: 30000 });
  } catch (err) {
    await page.screenshot({ path: path.join(outDir, 'login-failed.png'), fullPage: true });
    writeFileSync(path.join(outDir, 'login-failed.html'), await page.content());
    throw err;
  }
}

for (const item of cases) {
  const context = await browser.newContext({
    viewport: { width: item.w, height: item.h },
    locale: item.lang === 'ar' ? 'ar-EG' : 'en-US',
    colorScheme: item.theme,
  });
  const page = await context.newPage();
  await openAuthedPage(context, page);
  await page.evaluate(
    ({ lang, theme }: { lang: string; theme: string }) => {
      localStorage.setItem('dyar-lang', lang);
      localStorage.setItem('dyar-theme', theme);
      document.documentElement.setAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');
      document.documentElement.setAttribute('lang', lang);
      document.documentElement.classList.toggle('dark', theme === 'dark');
    },
    { lang: item.lang, theme: item.theme }
  );
  const vp = page.viewportSize();
  for (const route of routes) {
    await page.goto(`${base}${route.path}`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(800);
    const actual = page.viewportSize();
    const file = `${route.name}-${item.w}x${item.h}-${item.lang}-${item.theme}.png`;
    const dest = path.join(outDir, file);
    await page.screenshot({ path: dest, fullPage: true });
    coverage.push({
      route: route.path,
      requested: `${item.w}x${item.h}`,
      actual: actual ? `${actual.width}x${actual.height}` : null,
      lang: item.lang,
      theme: item.theme,
      file,
      viewportMatch: Boolean(vp && vp.width === item.w && vp.height === item.h),
    });
  }
  await context.close();
}

await browser.close();
writeFileSync(path.join(outDir, 'coverage.json'), JSON.stringify({ ok: true, coverage }, null, 2));
console.log(JSON.stringify({ ok: true, outDir, cases: coverage.length }));
