/**
 * Browser AR/EN CRM workflow against the local Next.js UI.
 * Uses a synthetic user. Does not print secrets.
 */
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { hashPassword } from '../src/auth/password.js';
import { closeDatabase, query } from '../src/db.js';
import { assertRuntimeReady } from '../src/readiness.js';

const require = createRequire(import.meta.url);
const PASSWORD = 'Phase3Browser#2026A';
const RUN = `p3b_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`;
const BASE = process.env.DYAR_BROWSER_BASE || 'http://localhost:3001';
const results: string[] = [];
const fixture = { userIds: [] as string[], customerIds: [] as string[], leadCodes: [] as string[], projectCodes: [] as string[] };

function record(name: string) {
  results.push(name);
}

async function collectRunRows() {
  const leads = await query<{ code: string; customer_id: string }>(
    `select code, customer_id::text from public.leads where ar_name like $1 or en_name like $1 or ar_name like 'Inquiry p3b_%' or ar_name like 'Browser p3b_%'`,
    [`%${RUN}%`]
  );
  for (const row of leads.rows) {
    fixture.leadCodes.push(row.code);
    if (row.customer_id) fixture.customerIds.push(row.customer_id);
  }
  const customers = await query<{ id: string }>(
    `select id::text from public.customers where full_name like $1 or full_name like 'Browser p3b_%' or full_name like 'Inquiry p3b_%'`,
    [`%${RUN}%`]
  );
  fixture.customerIds.push(...customers.rows.map((row) => row.id));
  if (fixture.leadCodes.length) {
    const projects = await query<{ code: string }>(
      `select code from public.projects where lead_id in (select id from public.leads where code = any($1::text[]))`,
      [fixture.leadCodes]
    );
    fixture.projectCodes.push(...projects.rows.map((row) => row.code));
  }
}

async function cleanup() {
  await collectRunRows();
  fixture.leadCodes = [...new Set(fixture.leadCodes)];
  fixture.customerIds = [...new Set(fixture.customerIds)];
  fixture.projectCodes = [...new Set(fixture.projectCodes)];
  if (fixture.customerIds.length) {
    await query(`update public.customers set first_conversion_lead_id = null where id = any($1::uuid[])`, [fixture.customerIds]);
  }
  if (fixture.leadCodes.length) {
    await query(
      `update public.leads set preliminary_project_id = null, converted_project_id = null, unit_id = null where code = any($1::text[])`,
      [fixture.leadCodes]
    );
    await query(`delete from public.lead_conversion_events where lead_id in (select id from public.leads where code = any($1::text[]))`, [
      fixture.leadCodes,
    ]);
    await query(
      `delete from public.lead_follow_up_events where lead_id in (select id from public.leads where code = any($1::text[]))`,
      [fixture.leadCodes]
    );
    await query(`delete from public.lead_follow_ups where lead_id in (select id from public.leads where code = any($1::text[]))`, [
      fixture.leadCodes,
    ]);
    await query(`delete from public.lead_status_history where lead_code = any($1::text[])`, [fixture.leadCodes]);
    await query(`delete from public.customer_status_history where lead_id in (select id from public.leads where code = any($1::text[]))`, [
      fixture.leadCodes,
    ]);
    await query(`delete from public.customer_interactions where lead_code = any($1::text[])`, [fixture.leadCodes]);
  }
  if (fixture.projectCodes.length) {
    await query(`delete from public.notifications where en_text like any($1::text[])`, [
      fixture.projectCodes.map((code) => `%${code}%`),
    ]);
    await query(`update public.projects set lead_id = null, customer_id = null, unit_id = null where code = any($1::text[])`, [
      fixture.projectCodes,
    ]);
  }
  if (fixture.leadCodes.length) {
    await query(`delete from public.leads where code = any($1::text[])`, [fixture.leadCodes]);
  }
  if (fixture.projectCodes.length) {
    await query(`delete from public.projects where code = any($1::text[])`, [fixture.projectCodes]);
  }
  if (fixture.customerIds.length) {
    await query(`delete from public.customer_status_history where customer_id = any($1::uuid[])`, [fixture.customerIds]);
    await query(`delete from public.customer_interactions where customer_id = any($1::uuid[])`, [fixture.customerIds]);
    await query(`delete from public.customers where id = any($1::uuid[])`, [fixture.customerIds]);
  }
  if (fixture.userIds.length) {
    await query(`delete from public.user_sessions where user_id = any($1::uuid[])`, [fixture.userIds]);
    await query(`delete from public.user_access_scopes where user_id = any($1::uuid[])`, [fixture.userIds]);
    await query(`delete from public.user_roles where user_id = any($1::uuid[])`, [fixture.userIds]);
    await query(
      `update public.users set is_active = false, login_enabled = false, is_synthetic = true, updated_at = now() where id = any($1::uuid[])`,
      [fixture.userIds]
    );
  }
}

async function main() {
  await assertRuntimeReady();
  const rootRole = await query<{ id: string }>(`select id from public.roles where code='system_root'`);
  const created = await query<{ id: string }>(
    `insert into public.users (username, password_hash, ar_name, en_name, is_active, is_root, login_enabled, is_synthetic)
     values ($1,$2,'تحقق','Verify',true,true,true,true) returning id`,
    [`${RUN}_root`, hashPassword(PASSWORD)]
  );
  fixture.userIds.push(created.rows[0].id);
  await query(`insert into public.user_roles (user_id, role_id) values ($1,$2)`, [created.rows[0].id, rootRole.rows[0].id]);
  await query(`insert into public.user_access_scopes (user_id, scope_type) values ($1,'all_resources')`, [created.rows[0].id]);

  let playwright: typeof import('playwright-core');
  try {
    playwright = require('playwright-core') as typeof import('playwright-core');
  } catch {
    throw new Error('playwright-core is required for browser verification');
  }

  const browser = await playwright.chromium.launch({
    channel: process.env.DYAR_BROWSER_CHANNEL || 'msedge',
    headless: true,
  });
  const page = await browser.newPage();
  page.setDefaultTimeout(20000);
  try {
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await page.getByRole('heading', { name: 'Sign in' }).waitFor();
    record('login-english');

    await page.getByLabel('Username').fill(`${RUN}_root`);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByRole('button', { name: 'Sales & CRM' }).waitFor();
    record('session-established');

    await page.getByRole('button', { name: 'Sales & CRM' }).click();
    await page.getByRole('heading', { name: 'Sales & CRM' }).waitFor();
    await page.getByText('Unique customers').waitFor();
    await page.getByText('Conversion rate').waitFor();
    await page.getByText('A preliminary project does not convert the customer.').waitFor();
    record('dashboard-english');

    await page.getByRole('button', { name: 'Customers', exact: true }).click();
    const custPhone = `011${String(Date.now()).slice(-8)}`;
    await page.getByPlaceholder('Full name').fill(`Browser ${RUN}`);
    await page.getByPlaceholder('Phone', { exact: true }).fill(custPhone);
    await page.getByRole('button', { name: 'Save' }).click();
    await page.getByText('Customer saved').waitFor();
    record('customer-create-english');

    await page.getByRole('button', { name: 'Leads', exact: true }).click();
    const leadPhone = `012${String(Date.now()).slice(-8)}`;
    await page.getByPlaceholder('Name', { exact: true }).fill(`Inquiry ${RUN}`);
    await page.getByPlaceholder('Phone', { exact: true }).fill(leadPhone);
    await page.getByPlaceholder('Location').fill('New Cairo');
    await page.getByRole('button', { name: 'Save' }).click();
    await page.getByText('Inquiry saved').waitFor();
    record('lead-create-english');

    await page.getByRole('button', { name: 'Prelim. project' }).first().click();
    await page.getByText('Preliminary project').waitFor();
    record('preliminary-project-english');

    await page.getByRole('button', { name: 'Confirm contract' }).first().click();
    await page.getByText('Contract confirmed').waitFor();
    record('confirm-contract-english');

    await page.getByRole('button', { name: 'Analytics', exact: true }).click();
    await page.getByText('Period conversions').waitFor();
    record('analytics-english');

    await page.getByRole('button', { name: 'العربية' }).click();
    await page.getByRole('button', { name: 'المبيعات وإدارة العملاء', exact: true }).click();
    await page.getByRole('heading', { name: 'المبيعات وإدارة العملاء' }).waitFor();
    await page.getByText('عملاء فريدون').waitFor();
    await page.getByText('معدل التحويل').waitFor();
    await page.getByRole('button', { name: 'العملاء', exact: true }).click();
    await page.getByRole('heading', { name: 'عميل جديد' }).waitFor();
    await page.getByRole('button', { name: 'الاستفسارات', exact: true }).click();
    await page.getByRole('heading', { name: 'استفسار جديد' }).waitFor();
    await page.getByRole('button', { name: 'تأكيد عقد' }).first().waitFor();
    record('workflow-arabic');
  } finally {
    await browser.close();
  }

  console.log(JSON.stringify({ ok: true, run: RUN, tests: results, count: results.length }));
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  try {
    await cleanup();
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
  await closeDatabase();
}
