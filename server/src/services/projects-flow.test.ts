/**
 * Phase 6 project management core. Isolated unique-run fixtures only.
 * Requires DYAR_ISOLATED_TEST_DATABASE=1. Does not migrate production.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import '../config.js';
import { hashPassword } from '../auth/password.js';
import type { AuthUser } from '../auth/types.js';
import { query } from '../db.js';
import { HttpError } from '../errors.js';
import { assertRuntimeReady } from '../readiness.js';
import {
  assertIsolatedLiveIdentity,
  attachIsolatedTestDatabase,
  detachIsolatedTestDatabase,
} from '../sync/isolated-test-database.js';
import { isQuotesSchemaReady, resetQuotesSchemaCache } from './quotes-schema.js';
import { isProjectManagementSchemaReady, resetProjectManagementSchemaCache } from './projects-schema.js';
import {
  addMember,
  completeProjectTask,
  completeStage,
  createProjectTask,
  createStage,
  getProject,
  handoverStage,
  listProjectTasks,
  listProjectsPage,
  patchProject,
  patchStage,
  removeMember,
} from './projects.js';

const RUN = `tpm_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`;

function actor(id: string, extra: string[] = []): AuthUser {
  const perms = ['projects.read', 'projects.update', 'projects.create', 'tasks.assign', 'tasks.update', ...extra];
  return {
    id,
    username: `${RUN}_u`,
    arName: 'م',
    enName: 'T',
    email: null,
    phone: '',
    departmentId: null,
    isActive: true,
    isRoot: false,
    loginEnabled: true,
    mustResetPassword: false,
    lastLoginAt: null,
    roles: [],
    grants: perms,
    denials: [],
    effectivePermissions: perms,
    scopes: [{ id: `${RUN}-scope`, scopeType: 'all_resources', resourceId: null }],
    sessionId: `${RUN}-session`,
  };
}

async function main() {
  process.env.DYAR_ISOLATED_TEST_DATABASE = '1';
  attachIsolatedTestDatabase();
  await assertRuntimeReady();
  const identity = await query<{ db_name: string; db_user: string; server_addr: string | null }>(
    `select current_database() as db_name, current_user as db_user, inet_server_addr()::text as server_addr`
  );
  assertIsolatedLiveIdentity(identity.rows[0] || {});
  resetProjectManagementSchemaCache();
  resetQuotesSchemaCache();
  assert.equal(await isProjectManagementSchemaReady(), true);

  const password = hashPassword('Iso@2026Pm');
  const user = await query<{ id: string }>(
    `insert into public.users (username, password_hash, ar_name, en_name, is_active, is_root, login_enabled, is_synthetic)
     values ($1,$2,'م','T',true,false,true,true) returning id::text`,
    [`${RUN}_u`, password]
  );
  const userId = user.rows[0].id;
  const outsider = await query<{ id: string }>(
    `insert into public.users (username, password_hash, ar_name, en_name, is_active, is_root, login_enabled, is_synthetic)
     values ($1,$2,'خ','X',true,false,true,true) returning id::text`,
    [`${RUN}_x`, password]
  );
  const customer = await query<{ id: string }>(
    `insert into public.customers (code, full_name, phone, phone_normalized, status)
     values ($1,$2,'01000000002','01000000002','potential') returning id::text`,
    [`CUS-${RUN}`, `Cust ${RUN}`]
  );
  const project = await query<{ id: string; uid: string }>(
    `insert into public.projects (
       code, ar_name, en_name, ar_client, en_client, ar_pm, en_pm,
       contract, cost, profit, completion, status, deadline, commercial_status, customer_id, manager_user_id
     ) values ($1,'مشروع','Project','عميل','Client','مدير','Manager',0,0,0,0,'onTrack','2027-04-30','preliminary',$2::uuid,$3::uuid)
     returning id::text, uid::text`,
    [`PRJ-${RUN}`, customer.rows[0].id, userId]
  );
  const other = await query<{ id: string; uid: string }>(
    `insert into public.projects (
       code, ar_name, en_name, ar_client, en_client, ar_pm, en_pm,
       contract, cost, profit, completion, status, deadline, commercial_status
     ) values ($1,'آخر','Other','ع','C','م','M',0,0,0,0,'onTrack','2027-04-30','preliminary')
     returning id::text, uid::text`,
    [`PRJ2-${RUN}`]
  );

  const me = actor(userId, ['finance.selling.read']);
  const listed = await listProjectsPage({ q: RUN }, me);
  assert.ok(listed.items.some((row) => String(row.code) === `PRJ-${RUN}`));
  assert.ok(listed.totals.total >= 1);
  assert.equal(listed.schemaReady, true);

  const byUid = await getProject(project.rows[0].uid, me);
  assert.equal(String(byUid.code), `PRJ-${RUN}`);
  const byCode = await getProject(`PRJ-${RUN}`, me);
  assert.equal(String(byUid.uid || byUid.id), String(byCode.uid || byCode.id));

  const scoped = actor(userId, ['finance.selling.read']);
  scoped.scopes = [{ id: `${RUN}-sel`, scopeType: 'selected_projects', resourceId: other.rows[0].uid }];
  await assert.rejects(() => getProject(project.rows[0].uid, scoped), (err: unknown) => {
    assert.ok(err instanceof HttpError);
    assert.equal(err.status, 403);
    return true;
  });

  const managed = await patchProject(project.rows[0].uid, { managerUserId: userId }, me);
  assert.equal((managed.members as Array<Record<string, unknown>>).length, 1);
  assert.equal(String(managed.ar_pm), 'م');
  assert.equal(String(managed.en_pm), 'T');

  await assert.rejects(
    () =>
      createStage(
        project.rows[0].uid,
        { arName: 'خارج الفريق', enName: 'Outsider', responsibleUserId: outsider.rows[0].id },
        me
      ),
    (err: unknown) => {
      assert.ok(err instanceof HttpError);
      assert.equal(err.status, 400);
      assert.match(err.message, /project member/i);
      return true;
    }
  );

  const stages = await createStage(
    project.rows[0].uid,
    {
      arName: 'تأسيس',
      enName: 'Foundation',
      plannedStart: '2027-01-01',
      plannedEnd: '2027-01-31',
      responsibleUserId: userId,
    },
    me
  );
  const stageId = stages.items[0].id as string;
  assert.equal(String(stages.items[0].responsible_user_id), userId);
  assert.equal(Number(stages.items[0].progress), 0);
  assert.equal(stages.items[0].status, 'pending');

  await assert.rejects(() => patchStage(project.rows[0].uid, stageId, { status: 'in_progress' }, me), (err: unknown) => {
    assert.ok(err instanceof HttpError);
    assert.equal(err.status, 400);
    assert.match(err.message, /confirmed commercial contract/i);
    return true;
  });
  await assert.rejects(() => patchStage(project.rows[0].uid, stageId, { progress: 40 }, me), (err: unknown) => {
    assert.ok(err instanceof HttpError);
    assert.equal(err.status, 400);
    return true;
  });
  await assert.rejects(
    () => patchStage(project.rows[0].uid, stageId, { status: 'blocked', blockerNote: 'مواد ناقصة' }, me),
    (err: unknown) => {
      assert.ok(err instanceof HttpError);
      assert.equal(err.status, 400);
      return true;
    }
  );
  await assert.rejects(() => completeStage(project.rows[0].uid, stageId, me), (err: unknown) => {
    assert.ok(err instanceof HttpError);
    assert.equal(err.status, 400);
    return true;
  });

  const planned = await patchStage(
    project.rows[0].uid,
    stageId,
    { arName: 'تأسيس معدّل', enName: 'Foundation updated', plannedEnd: '2027-02-15' },
    me
  );
  assert.equal(planned.items[0].ar_name, 'تأسيس معدّل');
  assert.equal(planned.items[0].status, 'pending');
  assert.equal(Number(planned.items[0].progress), 0);

  const historic = await query<{ id: string }>(
    `insert into public.project_stages (
       project_id, sequence_no, name, ar_name, en_name, status, planned_start, planned_end, progress
     ) values ($1::bigint, 9, 'تاريخي', 'تاريخي', 'Historical', 'completed', '2026-01-01', '2026-01-10', 0)
     returning id::text`,
    [project.rows[0].id]
  );
  const historicId = historic.rows[0].id;
  const historicView = await getProject(project.rows[0].uid, me);
  const historicStage = (historicView.stages as Array<Record<string, unknown>>).find((item) => item.id === historicId);
  assert.equal(historicStage?.status, 'completed');
  assert.equal(Number(historicStage?.progress), 100);
  const historicStored = await query<{ progress: string; status: string }>(
    `select progress::text, status from public.project_stages where id = $1::uuid`,
    [historicId]
  );
  assert.equal(Number(historicStored.rows[0].progress), 0);
  assert.equal(historicStored.rows[0].status, 'completed');

  const updater = actor(userId);
  await assert.rejects(() => handoverStage(project.rows[0].uid, historicId, updater), (err: unknown) => {
    assert.ok(err instanceof HttpError);
    assert.equal(err.status, 403);
    return true;
  });

  const approver = actor(userId, ['projects.approve']);
  await assert.rejects(() => handoverStage(project.rows[0].uid, historicId, approver), (err: unknown) => {
    assert.ok(err instanceof HttpError);
    assert.equal(err.status, 400);
    assert.match(err.message, /confirmed commercial contract/i);
    return true;
  });

  await query(`update public.projects set commercial_status = 'contracted' where id = $1::bigint`, [project.rows[0].id]);
  await patchStage(project.rows[0].uid, stageId, { status: 'in_progress', progress: 40 }, me);
  await completeStage(project.rows[0].uid, stageId, me);
  const handed = await handoverStage(project.rows[0].uid, stageId, approver);
  const handedStage = handed.items.find((item) => item.id === stageId);
  assert.ok(handedStage?.handed_over_at);
  assert.equal(Number(handedStage?.progress), 100);

  const afterPatch = await patchProject(project.rows[0].uid, { status: 'delayed' }, me);
  assert.equal(afterPatch.status, 'delayed');
  assert.equal(String((afterPatch as Record<string, unknown>).commercial_status), 'contracted');
  assert.ok(((afterPatch.members as Array<unknown>) || []).length >= 1);

  await assert.rejects(
    () => createStage(project.rows[0].uid, { arName: '  ', enName: '  ' }, me),
    (err: unknown) => {
      assert.ok(err instanceof HttpError);
      assert.equal(err.status, 400);
      return true;
    }
  );

  const second = await createStage(
    project.rows[0].uid,
    { arName: 'مباني', enName: 'Structure', plannedStart: '2027-02-01', plannedEnd: '2027-02-28' },
    me
  );
  const secondId = second.items.find((item) => item.ar_name === 'مباني')?.id as string;
  await patchStage(project.rows[0].uid, secondId, { status: 'blocked', blockerNote: 'مواد ناقصة' }, me);
  const blocked = await getProject(project.rows[0].uid, me);
  const blockedStage = (blocked.stages as Array<Record<string, unknown>>).find((item) => item.id === secondId);
  assert.equal(blockedStage?.status, 'blocked');
  assert.equal(blockedStage?.blocker_note, 'مواد ناقصة');
  await assert.rejects(() => completeStage(project.rows[0].uid, secondId, me), (err: unknown) => {
    assert.ok(err instanceof HttpError);
    assert.equal(err.status, 400);
    return true;
  });
  await patchStage(project.rows[0].uid, secondId, { status: 'in_progress', blockerNote: null, progress: 70 }, me);
  const cleared = await getProject(project.rows[0].uid, me);
  const clearedStage = (cleared.stages as Array<Record<string, unknown>>).find((item) => item.id === secondId);
  assert.equal(clearedStage?.status, 'in_progress');
  assert.equal(clearedStage?.blocker_note, null);
  assert.equal(Number(clearedStage?.progress), 70);
  assert.ok(Number(cleared.completion) > 0);

  await assert.rejects(
    () => createProjectTask(project.rows[0].uid, { title: `Task ${RUN}`, assigneeUserId: outsider.rows[0].id, deadline: '2027-02-01' }, me),
    (err: unknown) => {
      assert.ok(err instanceof HttpError);
      assert.equal(err.status, 400);
      return true;
    }
  );

  const membered = await addMember(project.rows[0].uid, { userId: outsider.rows[0].id, roleCode: 'site_eng' }, me);
  assert.ok(((membered.members as Array<unknown>) || []).length >= 2);
  const outsiderMember = (membered.members as Array<{ id: string; user_id: string }>).find(
    (item) => item.user_id === outsider.rows[0].id
  );
  assert.ok(outsiderMember);

  const tasksBefore = await listProjectTasks(project.rows[0].uid, me);
  assert.ok(Array.isArray(tasksBefore.items));
  const createdTasks = await createProjectTask(
    project.rows[0].uid,
    { title: `Task ${RUN}`, assigneeUserId: outsider.rows[0].id, deadline: '2027-02-01' },
    me
  );
  assert.equal(createdTasks.items.length, 1);
  const persistedTask = await query<{ n: string }>(
    `select count(*)::text as n from public.tasks where code = $1`,
    [createdTasks.items[0].code]
  );
  assert.equal(persistedTask.rows[0].n, '1');
  const ambiguous = await query<{ id: string; code: string }>(
    `insert into public.tasks (
       code, ar_title, en_title, emp_code, ar_proj, en_proj, deadline, status, project_id
     ) values ($1,'ملتبس','Ambiguous','x',$2,$3,'2027-02-01','inProgress',$4::bigint)
     returning id::text, code`,
    [`TSK-AMB-${RUN}`, 'مشروع', 'Project', other.rows[0].id]
  );
  const scopedTasks = await listProjectTasks(project.rows[0].uid, me);
  assert.equal(
    scopedTasks.items.some((item) => item.code === ambiguous.rows[0].code),
    false
  );
  await assert.rejects(
    () => completeProjectTask(project.rows[0].uid, ambiguous.rows[0].id, me),
    (err: unknown) => {
      assert.ok(err instanceof HttpError);
      assert.equal(err.status, 404);
      return true;
    }
  );
  await assert.rejects(() => removeMember(project.rows[0].uid, outsiderMember.id, me), (err: unknown) => {
    assert.ok(err instanceof HttpError);
    assert.equal(err.status, 400);
    assert.match(err.message, /in-progress task/i);
    return true;
  });
  const done = await completeProjectTask(project.rows[0].uid, String(createdTasks.items[0].id), me);
  assert.equal(done.items[0].status, 'done');
  const leftover = await query<{ status: string }>(`select status from public.tasks where code = $1`, [
    ambiguous.rows[0].code,
  ]);
  assert.equal(leftover.rows[0].status, 'inProgress');
  const demembered = await removeMember(project.rows[0].uid, outsiderMember.id, me);
  assert.equal(
    (demembered.members as Array<{ user_id: string }>).some((item) => item.user_id === outsider.rows[0].id),
    false
  );
  const reopened = await getProject(project.rows[0].uid, me);
  assert.equal(String(reopened.status), 'delayed');
  const hidden = actor(userId);
  const redacted = await getProject(project.rows[0].uid, hidden);
  assert.equal(redacted.contract, null);

  await query(`delete from public.tasks where code = any($1::text[])`, [
    [createdTasks.items[0].code, ambiguous.rows[0].code],
  ]);
  await query(`delete from public.project_members where project_id = any($1::bigint[])`, [
    [project.rows[0].id, other.rows[0].id],
  ]);

  if (await isQuotesSchemaReady()) {
    const contract = await query<{ id: string }>(
      `insert into public.contracts (code, project_id, currency, status, contractual_amount)
       values ($1,$2::bigint,'EGP','confirmed',100000) returning id::text`,
      [`CNT-${RUN}`, project.rows[0].id]
    );
    await query(
      `insert into public.contract_payment_stages (contract_id, sequence_no, name, amount, percent, conditions)
       values ($1::uuid, 1, 'دفعة تعاقد', 20000, 20, '')`,
      [contract.rows[0].id]
    );
    const loaded = await getProject(project.rows[0].uid, me);
    const payments = (loaded.paymentStages || []) as Array<{ payment_status: string }>;
    assert.ok(payments.length >= 1);
    for (const stage of payments) {
      assert.notEqual(stage.payment_status, 'paid');
      assert.ok(['unavailable', 'unverified', 'recorded'].includes(stage.payment_status));
    }
    await query(`delete from public.contract_payment_stages where contract_id = $1::uuid`, [contract.rows[0].id]);
    await query(`delete from public.contracts where id = $1::uuid`, [contract.rows[0].id]);
  }

  await query(`delete from public.project_stages where project_id = any($1::bigint[])`, [
    [project.rows[0].id, other.rows[0].id],
  ]);
  await query(`delete from public.projects where id = any($1::bigint[])`, [[project.rows[0].id, other.rows[0].id]]);
  await query(`delete from public.customers where id = $1::uuid`, [customer.rows[0].id]);
  await query(
    `update public.users set is_active = false, login_enabled = false, username = username || '-retired' where id = any($1::uuid[]) and username not like '%-retired'`,
    [[userId, outsider.rows[0].id]]
  );
  await detachIsolatedTestDatabase();
  console.log('projects-flow tests passed');
}

main().catch(async (error) => {
  console.error(error);
  await detachIsolatedTestDatabase().catch(() => undefined);
  process.exit(1);
});
