/**
 * Isolated survey/drawing file storage and drawing-approval document gate.
 * Requires DYAR_ISOLATED_TEST_DATABASE=1.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { config, reloadEnv } from '../config.js';
import { hashPassword } from '../auth/password.js';
import type { AuthUser } from '../auth/types.js';
import { query } from '../db.js';
import { HttpError } from '../errors.js';
import { absoluteStoragePath } from '../files/storage.js';
import { assertRuntimeReady } from '../readiness.js';
import {
  assertIsolatedLiveIdentity,
  attachIsolatedTestDatabase,
  detachIsolatedTestDatabase,
} from '../sync/isolated-test-database.js';
import {
  addDrawingRevision,
  addSurveyDocument,
  createDrawing,
  downloadFile,
  reviewDrawing,
  scheduleSurvey,
} from './tech.ts';

const RUN = `tfile_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`;
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwADhQGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);
const fixture = {
  userIds: [] as string[],
  projectCodes: [] as string[],
  surveyIds: [] as string[],
  drawingIds: [] as string[],
  fileIds: [] as string[],
};

function actor(id: string, extra: string[] = [], projectId?: string): AuthUser {
  const perms = [
    'technical_office.read',
    'surveys.schedule',
    'surveys.complete',
    'drawings.upload',
    'drawings.approve',
    'drawings.review',
    'files.read',
    ...extra,
  ];
  return {
    id,
    username: `${RUN}_u`,
    arName: 'م',
    enName: 'T',
    email: null,
    phone: '',
    departmentId: null,
    isActive: true,
    isRoot: extra.includes('root'),
    loginEnabled: true,
    mustResetPassword: false,
    lastLoginAt: null,
    roles: [],
    grants: perms,
    denials: [],
    effectivePermissions: perms,
    scopes: projectId
      ? [{ id: `${RUN}-p`, scopeType: 'selected_projects', resourceId: projectId }]
      : [{ id: `${RUN}-all`, scopeType: 'all_resources', resourceId: null }],
    sessionId: `${RUN}-session`,
  };
}

async function cleanup(storageRoot: string) {
  const errors: string[] = [];
  const run = async (label: string, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (error) {
      errors.push(`${label}: ${error instanceof Error ? error.message : 'failed'}`);
    }
  };
  if (fixture.surveyIds.length) {
    await run('survey_documents', () =>
      query(
        `delete from public.survey_documents where survey_id = any($1::uuid[])`,
        [fixture.surveyIds]
      ).then(() => undefined)
    );
    await run('survey_schedule_history', () =>
      query(`delete from public.survey_schedule_history where survey_id = any($1::uuid[])`, [fixture.surveyIds]).then(
        () => undefined
      )
    );
    await run('surveys', () =>
      query(`delete from public.site_surveys where id = any($1::uuid[])`, [fixture.surveyIds]).then(() => undefined)
    );
  }
  if (fixture.drawingIds.length) {
    await run('drawing_revisions', () =>
      query(`delete from public.drawing_revisions where drawing_request_id = any($1::bigint[])`, [
        fixture.drawingIds,
      ]).then(() => undefined)
    );
    await run('drawings', () =>
      query(`delete from public.drawing_requests where id = any($1::bigint[])`, [fixture.drawingIds]).then(
        () => undefined
      )
    );
  }
  if (fixture.fileIds.length) {
    await run('document_versions', () =>
      query(`delete from public.document_versions where file_id = any($1::uuid[])`, [fixture.fileIds]).then(
        () => undefined
      )
    );
    await run('files', () =>
      query(`delete from public.files where id = any($1::uuid[])`, [fixture.fileIds]).then(() => undefined)
    );
  }
  if (fixture.projectCodes.length) {
    await run('project_documents', () =>
      query(
        `delete from public.project_documents where project_id in (select id from public.projects where code = any($1::text[]))`,
        [fixture.projectCodes]
      ).then(() => undefined)
    );
    await run('projects', () =>
      query(`delete from public.projects where code = any($1::text[])`, [fixture.projectCodes]).then(() => undefined)
    );
  }
  if (fixture.userIds.length) {
    await run('users', () =>
      query(
        `update public.users set is_active = false, login_enabled = false, is_synthetic = true, updated_at = now() where id = any($1::uuid[])`,
        [fixture.userIds]
      ).then(() => undefined)
    );
  }
  await rm(storageRoot, { recursive: true, force: true });
  if (errors.length) throw new Error(`fixture cleanup failed: ${errors.join('; ')}`);
}

async function main() {
  const storageRoot = await mkdtemp(path.join(os.tmpdir(), `dyar-iso-files-${RUN}-`));
  process.env.DYAR_ISOLATED_TEST_DATABASE = '1';
  process.env.DYAR_FILE_MAX_BYTES = process.env.DYAR_FILE_MAX_BYTES || '10485760';
  reloadEnv();
  process.env.DYAR_FILE_STORAGE_DIR = storageRoot;
  config.fileStorageDir = storageRoot;
  attachIsolatedTestDatabase();
  try {
    await assertRuntimeReady();
    const identity = await query<{ db_name: string; db_user: string; server_addr: string | null }>(
      `select current_database() as db_name, current_user as db_user, inet_server_addr()::text as server_addr`
    );
    assertIsolatedLiveIdentity(identity.rows[0] || {});
    assert.ok(path.resolve(storageRoot).startsWith(os.tmpdir()));
    assert.equal(path.resolve(storageRoot).startsWith(path.resolve(process.cwd())), false);

    await query(
      `insert into public.users (username, password_hash, ar_name, en_name, is_active, is_root, login_enabled, is_synthetic)
       select 'iso_root_keeper', $1, 'حارس', 'Keeper', true, true, true, false
        where not exists (
          select 1 from public.users
           where is_root = true and is_active = true and is_synthetic = false
        )`,
      [hashPassword('IsoKeeper#2026A')]
    );
    const user = await query<{ id: string }>(
      `insert into public.users (username, password_hash, ar_name, en_name, is_active, is_root, login_enabled, is_synthetic)
       values ($1,$2,'م','T',true,true,true,true) returning id::text`,
      [`${RUN}_u`, hashPassword('TechFile#2026A')]
    );
    fixture.userIds.push(user.rows[0].id);
    const outsider = await query<{ id: string }>(
      `insert into public.users (username, password_hash, ar_name, en_name, is_active, is_root, login_enabled, is_synthetic)
       values ($1,$2,'خ','O',true,false,true,true) returning id::text`,
      [`${RUN}_o`, hashPassword('TechFile#2026B')]
    );
    fixture.userIds.push(outsider.rows[0].id);
    const otherProject = await query<{ id: string; uid: string }>(
      `insert into public.projects (
         code, ar_name, en_name, ar_client, en_client, ar_pm, en_pm,
         contract, cost, profit, completion, status, deadline, commercial_status
       ) values ($1,'أ','A','ع','C','م','M',0,0,0,0,'onTrack','2026-12-31','preliminary')
       returning id::text, uid::text`,
      [`PRJ2-${RUN}`]
    );
    fixture.projectCodes.push(`PRJ2-${RUN}`);
    const project = await query<{ id: string; uid: string }>(
      `insert into public.projects (
         code, ar_name, en_name, ar_client, en_client, ar_pm, en_pm,
         contract, cost, profit, completion, status, deadline, commercial_status
       ) values ($1,'مشروع','Project','عميل','Client','مدير','Manager',0,0,0,0,'onTrack','2026-12-31','preliminary')
       returning id::text, uid::text`,
      [`PRJ-${RUN}`]
    );
    fixture.projectCodes.push(`PRJ-${RUN}`);
    const me = actor(user.rows[0].id, ['root']);
    const out = actor(outsider.rows[0].id, [], otherProject.rows[0].uid);

    const survey = await scheduleSurvey(
      {
        projectId: project.rows[0].uid,
        engineerUserId: user.rows[0].id,
        scheduledAt: '2026-12-28T10:00:00.000Z',
        notes: 'file gate',
      },
      me
    );
    fixture.surveyIds.push(survey.id);
    const surveyFile = await addSurveyDocument(
      survey.id,
      { originalName: 'survey.png', declaredMime: 'image/png', body: PNG },
      me
    );
    fixture.fileIds.push(surveyFile.fileId);
    const surveyRow = await query<{ storage_key: string }>(`select storage_key from public.files where id = $1::uuid`, [
      surveyFile.fileId,
    ]);
    const surveyPath = absoluteStoragePath(surveyRow.rows[0].storage_key);
    assert.equal(existsSync(surveyPath), true);
    assert.ok(surveyPath.startsWith(storageRoot));
    const surveyDl = await downloadFile(surveyFile.fileId, me);
    assert.equal(surveyDl.mime_type, 'image/png');
    await assert.rejects(() => downloadFile(surveyFile.fileId, out), (err: unknown) => {
      assert.ok(err instanceof HttpError);
      assert.equal(err.status, 404);
      return true;
    });

    const drawing = await createDrawing(
      { projectId: project.rows[0].uid, title: 'بدون ملف', drawingKind: '2d' },
      me
    );
    fixture.drawingIds.push(drawing.id);
    await assert.rejects(() => reviewDrawing(drawing.id, { action: 'approve' }, me), (err: unknown) => {
      assert.ok(err instanceof HttpError);
      assert.equal(err.status, 400);
      return true;
    });
    const drawingFile = await addDrawingRevision(
      drawing.id,
      { originalName: 'plan.png', declaredMime: 'image/png', body: PNG, notes: 'rev1' },
      me
    );
    fixture.fileIds.push(drawingFile.fileId);
    const drawingPath = absoluteStoragePath(
      (
        await query<{ storage_key: string }>(`select storage_key from public.files where id = $1::uuid`, [
          drawingFile.fileId,
        ])
      ).rows[0].storage_key
    );
    assert.equal(existsSync(drawingPath), true);
    const approved = await reviewDrawing(drawing.id, { action: 'approve' }, me);
    assert.equal(approved.status, 'approved');
    await assert.rejects(() => downloadFile(drawingFile.fileId, out), (err: unknown) => {
      assert.ok(err instanceof HttpError);
      assert.equal(err.status, 404);
      return true;
    });
  } finally {
    await cleanup(storageRoot);
    await detachIsolatedTestDatabase();
  }
  console.log('tech-files tests passed');
}

main().catch(async (error) => {
  console.error(error);
  await detachIsolatedTestDatabase().catch(() => undefined);
  process.exit(1);
});
