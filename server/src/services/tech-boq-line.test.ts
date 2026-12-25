/**
 * Draft BOQ line partial updates. Isolated unique-run fixtures only.
 * Requires DYAR_ISOLATED_TEST_DATABASE=1. Not part of test:cache.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import '../config.js';
import { hashPassword } from '../auth/password.js';
import type { AuthUser } from '../auth/types.js';
import { query, withTransaction } from '../db.js';
import { HttpError } from '../errors.js';
import { assertRuntimeReady } from '../readiness.js';
import {
  assertIsolatedLiveIdentity,
  attachIsolatedTestDatabase,
  detachIsolatedTestDatabase,
} from '../sync/isolated-test-database.js';
import { quantityFromInput } from '../quantity.js';
import { deleteBoqLine, upsertBoqLine } from './tech.js';

const RUN = `tboq_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`;
const fixture = {
  userIds: [] as string[],
  projectCodes: [] as string[],
  drawingCodes: [] as string[],
  productSkus: [] as string[],
  categoryIds: [] as string[],
  roomIds: [] as string[],
  requirementIds: [] as string[],
  boqIds: [] as string[],
  lineIds: [] as string[],
};

function actor(id: string): AuthUser {
  return {
    id,
    username: `${RUN}_root`,
    arName: 'جذر',
    enName: 'Root',
    email: null,
    phone: '',
    departmentId: null,
    isActive: true,
    isRoot: true,
    loginEnabled: true,
    mustResetPassword: false,
    lastLoginAt: null,
    roles: [],
    grants: ['technical_office.read', 'boq.update', 'boq.approve'],
    denials: [],
    effectivePermissions: ['technical_office.read', 'boq.update', 'boq.approve'],
    scopes: [{ id: `${RUN}-scope`, scopeType: 'all_resources', resourceId: null }],
    sessionId: `${RUN}-session`,
  };
}

async function cleanup() {
  const errors: string[] = [];
  const run = async (label: string, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (error) {
      errors.push(`${label}: ${error instanceof Error ? error.message : 'failed'}`);
    }
  };
  if (fixture.lineIds.length) {
    await run('boq_lines', () =>
      query(`delete from public.boq_lines where id = any($1::uuid[])`, [fixture.lineIds]).then(() => undefined)
    );
  }
  if (fixture.boqIds.length) {
    await run('boq_versions', () =>
      query(`delete from public.boq_versions where id = any($1::uuid[])`, [fixture.boqIds]).then(() => undefined)
    );
  }
  if (fixture.requirementIds.length) {
    await run('room_requirements', () =>
      query(`delete from public.room_requirements where id = any($1::uuid[])`, [fixture.requirementIds]).then(
        () => undefined
      )
    );
  }
  if (fixture.roomIds.length) {
    await run('rooms', () => query(`delete from public.rooms where id = any($1::uuid[])`, [fixture.roomIds]).then(() => undefined));
  }
  if (fixture.drawingCodes.length) {
    await run('drawing_requests', () =>
      query(`delete from public.drawing_requests where code = any($1::text[])`, [fixture.drawingCodes]).then(
        () => undefined
      )
    );
  }
  if (fixture.productSkus.length) {
    await run('products', () =>
      query(`delete from public.products where sku = any($1::text[])`, [fixture.productSkus]).then(() => undefined)
    );
  }
  if (fixture.categoryIds.length) {
    await run('product_categories', () =>
      query(`delete from public.product_categories where id = any($1::uuid[])`, [fixture.categoryIds]).then(
        () => undefined
      )
    );
  }
  if (fixture.projectCodes.length) {
    await run('projects', () =>
      query(`delete from public.projects where code = any($1::text[])`, [fixture.projectCodes]).then(() => undefined)
    );
  }
  if (fixture.userIds.length) {
    await run('user_sessions', () =>
      query(`delete from public.user_sessions where user_id = any($1::uuid[])`, [fixture.userIds]).then(() => undefined)
    );
    await run('user_permissions', () =>
      query(`delete from public.user_permissions where user_id = any($1::uuid[])`, [fixture.userIds]).then(
        () => undefined
      )
    );
    await run('user_access_scopes', () =>
      query(`delete from public.user_access_scopes where user_id = any($1::uuid[])`, [fixture.userIds]).then(
        () => undefined
      )
    );
    await run('user_roles', () =>
      query(`delete from public.user_roles where user_id = any($1::uuid[])`, [fixture.userIds]).then(() => undefined)
    );
    await run('users', () =>
      query(
        `update public.users set is_active = false, login_enabled = false, is_synthetic = true, updated_at = now() where id = any($1::uuid[])`,
        [fixture.userIds]
      ).then(() => undefined)
    );
  }
  if (errors.length) throw new Error(`fixture cleanup failed: ${errors.join('; ')}`);
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  let isolatedAttached = false;
  let testError: unknown;
  try {
    process.env.DYAR_ISOLATED_TEST_DATABASE = '1';
    attachIsolatedTestDatabase();
    isolatedAttached = true;
    await assertRuntimeReady();
    const identity = await query<{ db_name: string; db_user: string; server_addr: string | null }>(
      `select current_database() as db_name, current_user as db_user, inet_server_addr()::text as server_addr`
    );
    assertIsolatedLiveIdentity(identity.rows[0] || {});

    const user = await query<{ id: string }>(
      `insert into public.users (username, password_hash, ar_name, en_name, is_active, is_root, login_enabled, is_synthetic)
       values ($1,$2,'جذر','RootBoq',true,true,true,true) returning id`,
      [`${RUN}_root`, hashPassword('TechBoqLine#2026A')]
    );
    fixture.userIds.push(user.rows[0].id);
    const rootRole = await query<{ id: string }>(`select id from public.roles where code='system_root'`);
    await query(`insert into public.user_roles (user_id, role_id) values ($1,$2)`, [
      user.rows[0].id,
      rootRole.rows[0].id,
    ]);
    await query(`insert into public.user_access_scopes (user_id, scope_type) values ($1,'all_resources')`, [
      user.rows[0].id,
    ]);
    const auth = actor(user.rows[0].id);

    const projectCode = `PRJ-${RUN}`;
    fixture.projectCodes.push(projectCode);
    const project = await query<{ id: string }>(
      `insert into public.projects (
         code, ar_name, en_name, ar_client, en_client, ar_pm, en_pm,
         contract, cost, profit, completion, status, deadline
       ) values ($1,'مشروع','Project','عميل','Client','مدير','Manager',0,0,0,0,'onTrack','2026-12-31')
       returning id::text`,
      [projectCode]
    );

    const drawingCode = `DRQ-${RUN}`;
    fixture.drawingCodes.push(drawingCode);
    const drawing = await query<{ id: string }>(
      `insert into public.drawing_requests (
         code, ar_client, en_client, ar_loc, en_loc, types, requested_at, status, project_id, title, drawing_kind
       ) values ($1,'عميل','Client','موقع','Site',ARRAY['2d']::text[], current_date, 'draft', $2::bigint, 'Plan', '2d')
       returning id::text`,
      [drawingCode, project.rows[0].id]
    );

    const uom = await query<{ id: string }>(`select id::text from public.units_of_measure where code = 'EA'`);
    const category = await query<{ id: string }>(
      `insert into public.product_categories (name) values ($1) returning id::text`,
      [`cat-${RUN}`]
    );
    fixture.categoryIds.push(category.rows[0].id);
    const sku = `SKU-${RUN}`;
    fixture.productSkus.push(sku);
    const product = await query<{ id: string }>(
      `insert into public.products (sku, category_id, base_uom_id, name, status)
       values ($1,$2::uuid,$3::uuid,'Tile','active') returning id::text`,
      [sku, category.rows[0].id, uom.rows[0].id]
    );

    const room = await query<{ id: string }>(
      `insert into public.rooms (project_id, name, room_type) values ($1::bigint, $2, 'living') returning id::text`,
      [project.rows[0].id, `room-${RUN}`]
    );
    fixture.roomIds.push(room.rows[0].id);
    const requirement = await query<{ id: string }>(
      `insert into public.room_requirements (room_id, product_id, trade, description, quantity, uom_id, status)
       values ($1::uuid,$2::uuid,'finishing','Wall tile',1,$3::uuid,'draft') returning id::text`,
      [room.rows[0].id, product.rows[0].id, uom.rows[0].id]
    );
    fixture.requirementIds.push(requirement.rows[0].id);

    const boqCode = `BOQ-${RUN}`;
    const boq = await query<{ id: string }>(
      `insert into public.boq_versions (project_id, version_no, status, code, title)
       values ($1::bigint, 1, 'draft', $2, 'Draft') returning id::text`,
      [project.rows[0].id, boqCode]
    );
    fixture.boqIds.push(boq.rows[0].id);

    const line = await query<{ id: string }>(
      `insert into public.boq_lines (
         boq_version_id, description, uom_id, quantity, work_category, item_code, measurement_basis,
         drawing_request_id, product_id, room_requirement_id, notes, confidence
       ) values ($1::uuid,'Wall tile',$2::uuid,1.2500,'finishing','IT-99','drawing',$3::bigint,$4::uuid,$5::uuid,'keep notes',0.9100)
       returning id::text`,
      [boq.rows[0].id, uom.rows[0].id, drawing.rows[0].id, product.rows[0].id, requirement.rows[0].id]
    );
    fixture.lineIds.push(line.rows[0].id);

    await upsertBoqLine(
      boq.rows[0].id,
      {
        id: line.rows[0].id,
        description: 'Wall tile',
        uomId: uom.rows[0].id,
        quantity: '3.5',
        workCategory: 'finishing',
        quantitySource: 'drawing',
      },
      auth
    );

    const persisted = await query<{
      quantity: string;
      item_code: string | null;
      work_category: string | null;
      measurement_basis: string | null;
      drawing_request_id: string | null;
      product_id: string | null;
      room_requirement_id: string | null;
      notes: string | null;
      confidence: string | null;
      description: string;
      uom_id: string;
    }>(
      `select quantity::text, item_code, work_category, measurement_basis, drawing_request_id::text,
              product_id::text, room_requirement_id::text, notes, confidence::text, description, uom_id::text
         from public.boq_lines where id = $1::uuid`,
      [line.rows[0].id]
    );
    const row = persisted.rows[0];
    assert.equal(quantityFromInput(row.quantity), '3.5');
    assert.equal(row.description, 'Wall tile');
    assert.equal(row.uom_id, uom.rows[0].id);
    assert.equal(row.item_code, 'IT-99');
    assert.equal(row.work_category, 'finishing');
    assert.equal(row.measurement_basis, 'drawing');
    assert.equal(row.drawing_request_id, drawing.rows[0].id);
    assert.equal(row.product_id, product.rows[0].id);
    assert.equal(row.room_requirement_id, requirement.rows[0].id);
    assert.equal(row.notes, 'keep notes');
    assert.equal(row.confidence, '0.9100');

    const otherCode = `PRJ-X-${RUN}`;
    fixture.projectCodes.push(otherCode);
    const otherProject = await query<{ id: string }>(
      `insert into public.projects (
         code, ar_name, en_name, ar_client, en_client, ar_pm, en_pm,
         contract, cost, profit, completion, status, deadline
       ) values ($1,'آخر','Other','عميل','Client','مدير','Manager',0,0,0,0,'onTrack','2026-12-31')
       returning id::text`,
      [otherCode]
    );
    const otherRoom = await query<{ id: string }>(
      `insert into public.rooms (project_id, name, room_type) values ($1::bigint, $2, 'kitchen') returning id::text`,
      [otherProject.rows[0].id, `room-x-${RUN}`]
    );
    fixture.roomIds.push(otherRoom.rows[0].id);
    const otherRequirement = await query<{ id: string }>(
      `insert into public.room_requirements (room_id, product_id, trade, description, quantity, uom_id, status)
       values ($1::uuid,$2::uuid,'finishing','Other room',1,$3::uuid,'draft') returning id::text`,
      [otherRoom.rows[0].id, product.rows[0].id, uom.rows[0].id]
    );
    fixture.requirementIds.push(otherRequirement.rows[0].id);

    await assert.rejects(
      () =>
        upsertBoqLine(
          boq.rows[0].id,
          {
            id: line.rows[0].id,
            roomRequirementId: otherRequirement.rows[0].id,
          },
          auth
        ),
      (error: unknown) => error instanceof HttpError && error.status === 400
    );
    const afterReject = await query<{ room_requirement_id: string; quantity: string; item_code: string | null }>(
      `select room_requirement_id::text, quantity::text, item_code from public.boq_lines where id = $1::uuid`,
      [line.rows[0].id]
    );
    assert.equal(afterReject.rows[0].room_requirement_id, requirement.rows[0].id);
    assert.equal(quantityFromInput(afterReject.rows[0].quantity), '3.5');
    assert.equal(afterReject.rows[0].item_code, 'IT-99');

    await upsertBoqLine(
      boq.rows[0].id,
      {
        id: line.rows[0].id,
        roomRequirementId: requirement.rows[0].id,
      },
      auth
    );
    const afterSame = await query<{ room_requirement_id: string }>(
      `select room_requirement_id::text from public.boq_lines where id = $1::uuid`,
      [line.rows[0].id]
    );
    assert.equal(afterSame.rows[0].room_requirement_id, requirement.rows[0].id);

    const created = await upsertBoqLine(
      boq.rows[0].id,
      {
        description: 'Same project line',
        uomId: uom.rows[0].id,
        quantity: '1',
        roomRequirementId: requirement.rows[0].id,
      },
      auth
    );
    fixture.lineIds.push(created.id);

    let locked = false;
    let release!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const blocker = withTransaction(async (client) => {
      await client.query(`select b.id from public.boq_versions b where b.id = $1::uuid for update of b`, [
        boq.rows[0].id,
      ]);
      locked = true;
      await hold;
      await client.query(`update public.boq_versions set status = 'approved', updated_at = now() where id = $1::uuid`, [
        boq.rows[0].id,
      ]);
    });
    while (!locked) await wait(5);
    const racing = upsertBoqLine(boq.rows[0].id, { id: line.rows[0].id, quantity: '9' }, auth);
    await wait(40);
    release();
    await blocker;
    await assert.rejects(racing, (error: unknown) => error instanceof HttpError && error.status === 409);

    const afterRace = await query<{ quantity: string; item_code: string | null; status: string }>(
      `select l.quantity::text, l.item_code, b.status
         from public.boq_lines l join public.boq_versions b on b.id = l.boq_version_id
        where l.id = $1::uuid`,
      [line.rows[0].id]
    );
    assert.equal(afterRace.rows[0].status, 'approved');
    assert.equal(quantityFromInput(afterRace.rows[0].quantity), '3.5');
    assert.equal(afterRace.rows[0].item_code, 'IT-99');

    await assert.rejects(
      () => deleteBoqLine(boq.rows[0].id, line.rows[0].id, auth),
      (error: unknown) => error instanceof HttpError && error.status === 409
    );
    const stillThere = await query<{ n: string }>(
      `select count(*)::text as n from public.boq_lines where id = $1::uuid`,
      [line.rows[0].id]
    );
    assert.equal(Number(stillThere.rows[0].n), 1);

    const draft2 = await query<{ id: string }>(
      `insert into public.boq_versions (project_id, version_no, status, code, title)
       values ($1::bigint, 2, 'draft', $2, 'Draft 2') returning id::text`,
      [project.rows[0].id, `BOQ2-${RUN}`]
    );
    fixture.boqIds.push(draft2.rows[0].id);
    const line2 = await query<{ id: string }>(
      `insert into public.boq_lines (boq_version_id, description, uom_id, quantity)
       values ($1::uuid,'Delete race',$2::uuid,1) returning id::text`,
      [draft2.rows[0].id, uom.rows[0].id]
    );
    fixture.lineIds.push(line2.rows[0].id);

    await assert.rejects(
      () => deleteBoqLine(draft2.rows[0].id, '00000000-0000-4000-8000-000000000099', auth),
      (error: unknown) => error instanceof HttpError && error.status === 404
    );
    const missingUnchanged = await query<{ n: string }>(
      `select count(*)::text as n from public.boq_lines where boq_version_id = $1::uuid`,
      [draft2.rows[0].id]
    );
    assert.equal(Number(missingUnchanged.rows[0].n), 1);

    let deleteLocked = false;
    let releaseDelete!: () => void;
    const holdDelete = new Promise<void>((resolve) => {
      releaseDelete = resolve;
    });
    const approveBlocker = withTransaction(async (client) => {
      await client.query(`select b.id from public.boq_versions b where b.id = $1::uuid for update of b`, [
        draft2.rows[0].id,
      ]);
      deleteLocked = true;
      await holdDelete;
      await client.query(
        `update public.boq_versions set status = 'in_review', updated_at = now() where id = $1::uuid`,
        [draft2.rows[0].id]
      );
      await client.query(
        `update public.boq_versions set status = 'approved', updated_at = now() where id = $1::uuid`,
        [draft2.rows[0].id]
      );
    });
    while (!deleteLocked) await wait(5);
    const racingDelete = deleteBoqLine(draft2.rows[0].id, line2.rows[0].id, auth);
    await wait(40);
    releaseDelete();
    await approveBlocker;
    await assert.rejects(racingDelete, (error: unknown) => error instanceof HttpError && error.status === 409);
    const afterDeleteRace = await query<{ n: string; status: string }>(
      `select count(l.id)::text as n, b.status
         from public.boq_versions b
         left join public.boq_lines l on l.boq_version_id = b.id
        where b.id = $1::uuid
        group by b.status`,
      [draft2.rows[0].id]
    );
    assert.equal(afterDeleteRace.rows[0].status, 'approved');
    assert.equal(Number(afterDeleteRace.rows[0].n), 1);

    console.log('tech boq line partial-update tests passed');
  } catch (error) {
    testError = error;
  } finally {
    let cleanupError: unknown;
    if (isolatedAttached) {
      try {
        await cleanup();
      } catch (error) {
        cleanupError = error;
      }
      await detachIsolatedTestDatabase();
    }
    if (testError) throw testError;
    if (cleanupError) throw cleanupError;
  }
}

void main();
