/**
 * Phase 5 quotations/contracts. Isolated unique-run fixtures only.
 * Requires DYAR_ISOLATED_TEST_DATABASE=1.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import '../config.js';
import { hashPassword } from '../auth/password.js';
import type { AuthUser } from '../auth/types.js';
import { query } from '../db.js';
import { moneyFromInput } from '../money.js';
import { HttpError } from '../errors.js';
import { assertRuntimeReady } from '../readiness.js';
import {
  assertIsolatedLiveIdentity,
  attachIsolatedTestDatabase,
  detachIsolatedTestDatabase,
} from '../sync/isolated-test-database.js';
import { crmAnalytics } from './crm-analytics.ts';
import { applyLeadCommercialConversion } from './commercial-conversion.ts';
import { getReportSummary, getState } from './erp.ts';
import { isQuotesSchemaReady, resetQuotesSchemaCache } from './quotes-schema.ts';
import { computeAddendumImpact, sumMoney } from './quotes-calc.ts';
import {
  acceptAddendum,
  approveAddendum,
  approveContract,
  approvePricingVersion,
  approveQuotation,
  createAddendum,
  createContract,
  createPricingRequest,
  createPricingVersion,
  createQuotation,
  getAddendum,
  getContract,
  getQuotation,
  recordQuoteDecision,
  saveAddendumLines,
  savePaymentStages,
  savePricingLines,
  sendQuotation,
  submitContract,
  submitPricingVersion,
  submitQuotation,
} from './quotes.ts';
import { renderQuotationPdf, writePdfFixture } from './quote-pdf.ts';

const RUN = `tqc_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`;

function restricted(id: string, projectId: string, extra: string[] = []): AuthUser {
  const user = actor(id, extra);
  user.isRoot = false;
  user.username = `${RUN}_scoped`;
  user.scopes = [{ id: `${RUN}-p-${projectId}`, scopeType: 'selected_projects', resourceId: projectId }];
  return user;
}

function actor(id: string, extra: string[] = []): AuthUser {
  const perms = [
    'pricing.read',
    'pricing.manage',
    'pricing.approve',
    'quotations.read',
    'quotations.manage',
    'quotations.approve',
    'quotations.send',
    'contracts.read',
    'contracts.manage',
    'contracts.approve',
    'leads.convert',
    'finance.costs.read',
    'finance.costs.update',
    'finance.selling.read',
    'finance.selling.update',
    'finance.profits.read',
    'erp.state.read',
    'reports.read',
    'crm.analytics.read',
    'projects.read',
    ...extra,
  ];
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
  resetQuotesSchemaCache();
  assert.equal(await isQuotesSchemaReady(), true);

  const password = hashPassword('Iso@2026Qc');
  const user = await query<{ id: string }>(
    `insert into public.users (username, password_hash, ar_name, en_name, is_active, is_root, login_enabled, is_synthetic)
     values ($1,$2,'م','T',true,true,true,true) returning id::text`,
    [`${RUN}_u`, password]
  );
  const userId = user.rows[0].id;
  const user2 = await query<{ id: string }>(
    `insert into public.users (username, password_hash, ar_name, en_name, is_active, is_root, login_enabled, is_synthetic)
     values ($1,$2,'م2','T2',true,false,true,true) returning id::text`,
    [`${RUN}_u2`, password]
  );
  const user2Id = user2.rows[0].id;
  const customer = await query<{ id: string }>(
    `insert into public.customers (code, full_name, phone, phone_normalized, status)
     values ($1,$2,'01000000001','01000000001','potential') returning id::text`,
    [`CUS-${RUN}`, `Cust ${RUN}`]
  );
  const lead = await query<{ id: string }>(
    `insert into public.leads (
       code, ar_name, en_name, phone, phone_normalized, ar_loc, en_loc, area, ar_finish, en_finish,
       ar_emp, en_emp, status, follow_up, customer_id
     ) values ($1,'عميل','Lead','01000000001','01000000001','موقع','Site',120,'تشطيب','finishing','موظف','Staff','negotiation','2026-12-31',$2::uuid)
     returning id::text`,
    [`LED-${RUN}`, customer.rows[0].id]
  );
  const project = await query<{ id: string }>(
    `insert into public.projects (
       code, ar_name, en_name, ar_client, en_client, ar_pm, en_pm,
       contract, cost, profit, completion, status, deadline, commercial_status, customer_id, lead_id
     ) values ($1,'مشروع','Project','عميل','Client','مدير','Manager',0,0,0,0,'onTrack','2026-12-31','preliminary',$2::uuid,$3::bigint)
     returning id::text`,
    [`PRJ-${RUN}`, customer.rows[0].id, lead.rows[0].id]
  );
  await query(`update public.leads set preliminary_project_id = $2::bigint where id = $1::bigint`, [lead.rows[0].id, project.rows[0].id]);
  const uom = await query<{ id: string }>(`select id::text from public.units_of_measure limit 1`);
  const boq = await query<{ id: string }>(
    `insert into public.boq_versions (project_id, version_no, status, code, title, handed_off_at)
     values ($1::bigint,1,'handed_off',$2,'BOQ',now()) returning id::text`,
    [project.rows[0].id, `BOQ-${RUN}`]
  );
  const boqItems = [
    ['أعمال المحارة واللياسة الداخلية للجدران والأسقف', '85'],
    ['جبسم بورد أسقف معلقة مع إضاءة مخفية ومناهل صيانة', '42.5'],
    ['تأسيس كهرباء وتيار خفيف وفق المخطط المعتمد بما يشمل المواسير والعلب ونقاط القوى والإنارة ولوحات التوزيع الفرعية داخل الوحدة مع الالتزام بمسارات السقف المعلق وعدم تكسير بلاط الأرضيات بعد التسليم الابتدائي ويشمل ذلك أعمال الفحص والقياس والتسليم على المخطط التنفيذي المعتمد من المكتب الفني', '1'],
    ['لوحات توزيع شنايدر وتأسيس نقاط الإنارة والمفاتيح', '1'],
    ['تأسيس سباكة تغذية بمواسير BR وصرف PVC للوحدات الصحية', '1'],
    ['عزل حمامات ومناطق رطبة بمادة سيكا المعتمدة', '28'],
    ['تكييف سبليت وتأسيس النحاس والعوازل حتى الوحدات الخارجية', '3'],
    ['أرضيات بورسلين إسباني للصالون والغرف مع الوزر', '95'],
    ['أبواب خشبية داخلية ودهانات جوتن للجدران والأسقف', '8'],
    ['رخام المطبخ والحمامات شامل الأحواض والوزر والعتب وقص الزوايا الداخلية والخارجية ومعالجة التقاء الرخام مع الأرضيات البورسلين وفقاً للعينات المعتمدة من العميل دون أي تكاليف داخلية ظاهرة في هذا المستند', '12'],
  ];
  for (const [description, quantity] of boqItems) {
    await query(`insert into public.boq_lines (boq_version_id, description, quantity, uom_id) values ($1::uuid,$2,$3,$4::uuid)`, [
      boq.rows[0].id,
      description,
      quantity,
      uom.rows[0].id,
    ]);
  }

  const me = actor(userId);
  const request = await createPricingRequest({ boqVersionId: boq.rows[0].id }, me);
  await assert.rejects(() => createPricingRequest({ boqVersionId: boq.rows[0].id }, me), (err: unknown) => {
    assert.ok(err instanceof HttpError);
    assert.equal(err.status, 409);
    return true;
  });
  const version = await createPricingVersion(request.id, me);
  const loaded = await (await import('./quotes.ts')).getPricingVersion(version.id, me);
  const priced = (loaded.lines as Array<{ id: string }>).map((line, index) => ({
    id: line.id,
    materialCost: '12',
    laborCost: '8',
    otherCost: '0',
    sellingUnitPrice: String(30 + index * 5),
    discountAmount: index === 0 ? '15' : '0',
    taxAmount: index === 0 ? '10' : '0',
  }));
  await savePricingLines(version.id, priced, me);
  await submitPricingVersion(version.id, me);
  await approvePricingVersion(version.id, me);
  const quote = await createQuotation({ pricingVersionId: version.id }, me);
  await submitQuotation(quote.id, me);
  await approveQuotation(quote.id, me);
  await sendQuotation(quote.id, me);
  const gated = await applyLeadCommercialConversion({ leadId: lead.rows[0].id, user: me, source: 'crm_legacy' }).catch((err) => err);
  assert.ok(gated instanceof HttpError);
  await recordQuoteDecision(quote.id, { decision: 'accepted', summary: 'ok' }, me);
  const contract = await createContract({ quoteId: quote.id }, me);
  const otherProject = await query<{ id: string }>(
    `insert into public.projects (
       code, ar_name, en_name, ar_client, en_client, ar_pm, en_pm,
       contract, cost, profit, completion, status, deadline, commercial_status
     ) values ($1,'ب','B','ع','C','م','M',0,0,0,0,'onTrack','2026-12-31','preliminary') returning id::text`,
    [`PRJ2-${RUN}`]
  );
  const userA = restricted(userId, project.rows[0].id);
  const userB = restricted(user2Id, otherProject.rows[0].id);
  const scopedOk = await getQuotation(quote.id, userA);
  assert.equal(scopedOk.id, quote.id);
  await assert.rejects(() => getQuotation(quote.id, userB), (err: unknown) => {
    assert.ok(err instanceof HttpError);
    assert.equal(err.status, 404);
    return true;
  });
  await assert.rejects(() => getContract(contract.id, userB), (err: unknown) => {
    assert.ok(err instanceof HttpError);
    assert.equal(err.status, 404);
    return true;
  });
  await submitContract(contract.id, me);
  await assert.rejects(() => approveContract(contract.id, me), (err: unknown) => {
    assert.ok(err instanceof HttpError);
    assert.equal(err.status, 400);
    return true;
  });
  const loadedQuote = await getQuotation(quote.id, me);
  assert.equal(moneyFromInput(String(loadedQuote.discount_total)), '15');
  const discounted = ((loadedQuote.lines as Array<{ discount_amount?: string; line_sell?: string }>) || [])[0];
  assert.equal(moneyFromInput(String(discounted?.discount_amount || '0')), '15');
  assert.ok(discounted?.line_sell);
  assert.equal(moneyFromInput(String(loadedQuote.tax_total)), '10');
  assert.ok(moneyFromInput(String(loadedQuote.selling_total)));
  await savePaymentStages(
    contract.id,
    [
      { name: 'دفعة التعاقد', percent: '40' },
      { name: 'دفعة التأسيس', percent: '35' },
      { name: 'دفعة التسليم', percent: '25' },
    ],
    me
  );
  await approveContract(contract.id, me);
  await assert.rejects(() => savePaymentStages(contract.id, [{ name: 'x', amount: String(loadedQuote.selling_total) }], me), (err: unknown) => {
    assert.ok(err instanceof HttpError);
    assert.equal(err.status, 409);
    return true;
  });
  const emptyAddendum = await createAddendum({ contractId: contract.id, reason: 'empty' }, me);
  await assert.rejects(() => approveAddendum(emptyAddendum.id, me), (err: unknown) => {
    assert.ok(err instanceof HttpError);
    assert.equal(err.status, 409);
    return true;
  });
  const addendum = await createAddendum({ contractId: contract.id, reason: 'extra' }, me);
  await saveAddendumLines(
    addendum.id,
    {
      lines: [{ description: 'extra line', quantity: '1', unitPrice: '50', kind: 'add' }],
      scheduleImpactDays: '3',
      paymentScheduleImpact: 'Shift remaining stages after acceptance',
    },
    me
  );
  const draftAddendum = await getAddendum(addendum.id, me);
  assert.equal(moneyFromInput(String(draftAddendum.effective_amount)), moneyFromInput(String(draftAddendum.original_amount)));
  assert.equal(moneyFromInput(String(draftAddendum.pending_impact)), '50');
  assert.equal(String(draftAddendum.schedule_impact_days), '3');
  await approveAddendum(addendum.id, me);
  const beforeAccept = await getContract(contract.id, me);
  assert.equal(
    moneyFromInput(String(beforeAccept.revised_contractual_amount)),
    moneyFromInput(String(beforeAccept.contractual_amount))
  );
  await acceptAddendum(addendum.id, me);
  const afterAccept = await getContract(contract.id, me);
  assert.notEqual(
    moneyFromInput(String(afterAccept.revised_contractual_amount)),
    moneyFromInput(String(afterAccept.contractual_amount))
  );
  const sourceLines = await query<{ id: string; quantity: string; unit_price: string; uom_id: string | null }>(
    `select id::text, quantity::text, unit_price::text, uom_id::text
       from public.contract_lines
      where contract_id = $1::uuid and addendum_id is null
      order by created_at
      limit 4`,
    [contract.id]
  );
  const source = sourceLines.rows[0];
  const sourceB = sourceLines.rows[1];
  const sourceC = sourceLines.rows[2];
  const sourceD = sourceLines.rows[3];
  assert.ok(source?.id && sourceB?.id && sourceC?.id && sourceD?.id);
  const missingSource = await createAddendum({ contractId: contract.id, reason: 'qty no source' }, me);
  await assert.rejects(
    () =>
      saveAddendumLines(
        missingSource.id,
        { lines: [{ description: 'qty', quantity: '1', unitPrice: '10', kind: 'qty_adjust' }] },
        me
      ),
    (err: unknown) => {
      assert.ok(err instanceof HttpError);
      assert.equal(err.status, 400);
      return true;
    }
  );
  const otherBoq = await query<{ id: string }>(
    `insert into public.boq_versions (project_id, version_no, status, code, title)
     values ($1::bigint,1,'handed_off',$2,'other') returning id::text`,
    [otherProject.rows[0].id, `BOQ2-${RUN}`]
  );
  const foreignBoqLine = await query<{ id: string }>(
    `insert into public.boq_lines (boq_version_id, description, quantity, uom_id) values ($1::uuid,'foreign',1,$2::uuid) returning id::text`,
    [otherBoq.rows[0].id, uom.rows[0].id]
  );
  const foreignQuote = await query<{ id: string }>(
    `insert into public.customer_quotes (project_id, quote_code, revision_no, currency, status)
     values ($1::bigint,$2,1,'EGP','draft') returning id::text`,
    [otherProject.rows[0].id, `QT2-${RUN}`]
  );
  const foreignQuoteLine = await query<{ id: string }>(
    `insert into public.customer_quote_lines (quote_id, description, quantity, unit_price)
     values ($1::uuid,'foreign quote',1,10) returning id::text`,
    [foreignQuote.rows[0].id]
  );
  const scopedSources = await createAddendum({ contractId: contract.id, reason: 'foreign sources' }, me);
  await assert.rejects(
    () =>
      saveAddendumLines(
        scopedSources.id,
        { lines: [{ description: 'boq', quantity: '1', unitPrice: '1', kind: 'deduct', sourceBoqLineId: foreignBoqLine.rows[0].id }] },
        me
      ),
    (err: unknown) => {
      assert.ok(err instanceof HttpError);
      assert.equal(err.status, 400);
      return true;
    }
  );
  await assert.rejects(
    () =>
      saveAddendumLines(
        scopedSources.id,
        { lines: [{ description: 'quote', quantity: '1', unitPrice: '1', kind: 'deduct', sourceQuoteLineId: foreignQuoteLine.rows[0].id }] },
        me
      ),
    (err: unknown) => {
      assert.ok(err instanceof HttpError);
      assert.equal(err.status, 400);
      return true;
    }
  );
  const linkedQuote = await query<{ source_quote_line_id: string | null }>(
    `select source_quote_line_id::text as source_quote_line_id from public.contract_lines where id = $1::uuid`,
    [source.id]
  );
  assert.ok(linkedQuote.rows[0]?.source_quote_line_id);
  const conflictSources = await createAddendum({ contractId: contract.id, reason: 'conflict sources' }, me);
  await assert.rejects(
    () =>
      saveAddendumLines(
        conflictSources.id,
        {
          lines: [
            {
              description: 'conflict',
              quantity: '1',
              unitPrice: '1',
              kind: 'deduct',
              sourceLineId: source.id,
              sourceQuoteLineId: foreignQuoteLine.rows[0].id,
            },
          ],
        },
        me
      ),
    (err: unknown) => {
      assert.ok(err instanceof HttpError);
      assert.equal(err.status, 400);
      return true;
    }
  );
  const mixedSameItem = await createAddendum({ contractId: contract.id, reason: 'qty+replace same' }, me);
  await assert.rejects(
    () =>
      saveAddendumLines(
        mixedSameItem.id,
        {
          lines: [
            {
              description: 'qty',
              quantity: '-1',
              unitPrice: source.unit_price,
              kind: 'qty_adjust',
              sourceLineId: source.id,
            },
            {
              description: 'replace',
              quantity: '1',
              unitPrice: '10',
              kind: 'replace',
              sourceQuoteLineId: linkedQuote.rows[0].source_quote_line_id,
            },
          ],
        },
        me
      ),
    (err: unknown) => {
      assert.ok(err instanceof HttpError);
      assert.equal(err.status, 400);
      return true;
    }
  );
  const staleReplace = await createAddendum({ contractId: contract.id, reason: 'stale replace' }, me);
  await saveAddendumLines(
    staleReplace.id,
    {
      lines: [
        {
          description: 'replace before qty change',
          quantity: '2',
          unitPrice: '40',
          kind: 'replace',
          sourceLineId: sourceD.id,
        },
      ],
    },
    me
  );
  await approveAddendum(staleReplace.id, me);
  const qtyBeforeAccept = await createAddendum({ contractId: contract.id, reason: 'qty before stale accept' }, me);
  await saveAddendumLines(
    qtyBeforeAccept.id,
    {
      lines: [
        {
          description: 'qty changes source',
          quantity: '-1',
          unitPrice: sourceD.unit_price,
          kind: 'qty_adjust',
          sourceLineId: sourceD.id,
        },
      ],
    },
    me
  );
  await approveAddendum(qtyBeforeAccept.id, me);
  await acceptAddendum(qtyBeforeAccept.id, me);
  await assert.rejects(() => acceptAddendum(staleReplace.id, me), (err: unknown) => {
    assert.ok(err instanceof HttpError);
    assert.equal(err.status, 409);
    return true;
  });
  const reverted = await getAddendum(staleReplace.id, me);
  assert.equal(reverted.status, 'draft');
  const duplicateDeduct = await createAddendum({ contractId: contract.id, reason: 'dup deduct' }, me);
  await assert.rejects(
    () =>
      saveAddendumLines(
        duplicateDeduct.id,
        {
          lines: [
            { description: 'd1', quantity: '1', unitPrice: sourceC.unit_price, kind: 'deduct', sourceLineId: sourceC.id },
            { description: 'd2', quantity: '1', unitPrice: sourceC.unit_price, kind: 'deduct', sourceLineId: sourceC.id },
          ],
        },
        me
      ),
    (err: unknown) => {
      assert.ok(err instanceof HttpError);
      assert.equal(err.status, 400);
      return true;
    }
  );
  const excessive = await createAddendum({ contractId: contract.id, reason: 'too much qty' }, me);
  await assert.rejects(
    () =>
      saveAddendumLines(
        excessive.id,
        {
          lines: [
            {
              description: 'over',
              quantity: `-${moneyFromInput(source.quantity)}0`,
              unitPrice: source.unit_price,
              kind: 'qty_adjust',
              sourceLineId: source.id,
            },
          ],
        },
        me
      ),
    (err: unknown) => {
      assert.ok(err instanceof HttpError);
      assert.equal(err.status, 400);
      return true;
    }
  );
  const adjust = await createAddendum({ contractId: contract.id, reason: 'qty and replace' }, me);
  await saveAddendumLines(
    adjust.id,
    {
      lines: [
        {
          description: 'تعديل كمية بند أصلي',
          quantity: '-1',
          unitPrice: source.unit_price,
          kind: 'qty_adjust',
          uomId: source.uom_id,
          sourceLineId: source.id,
        },
        {
          description: 'استبدال بند أصلي',
          quantity: '4',
          unitPrice: '40',
          costUnitPrice: '8',
          kind: 'replace',
          uomId: sourceB.uom_id,
          sourceLineId: sourceB.id,
        },
      ],
    },
    me
  );
  const adjustDraft = await getAddendum(adjust.id, me);
  const priorQtyB = await query<{ q: string }>(
    `select coalesce(sum(cl.quantity), 0)::text as q
       from public.contract_lines cl
       join public.contract_addenda a on a.id = cl.addendum_id
      where cl.contract_id = $1::uuid
        and a.status in ('accepted', 'signed')
        and cl.adjustment_kind = 'qty_adjust'
        and cl.source_line_id = $2::uuid`,
    [contract.id, sourceB.id]
  );
  const qtyImpact = computeAddendumImpact({
    kind: 'qty_adjust',
    quantity: '-1',
    unitPrice: source.unit_price,
    sourceQuantity: source.quantity,
    sourceUnitPrice: source.unit_price,
  });
  const replaceImpact = computeAddendumImpact({
    kind: 'replace',
    quantity: '4',
    unitPrice: '40',
    costUnitPrice: '8',
    sourceQuantity: moneyFromInput(sumMoney([sourceB.quantity, priorQtyB.rows[0]?.q || '0'])),
    sourceUnitPrice: sourceB.unit_price,
  });
  assert.equal(moneyFromInput(String(adjustDraft.pending_impact)), moneyFromInput(sumMoney([qtyImpact.lineSell, replaceImpact.lineSell])));
  assert.equal((adjustDraft.lines as Array<Record<string, unknown>>)[0].uom_id, source.uom_id);
  assert.equal((adjustDraft.lines as Array<Record<string, unknown>>)[1].uom_id, source.uom_id);
  const effectiveBeforeAdjust = moneyFromInput(String((await getContract(contract.id, me)).revised_contractual_amount));
  await approveAddendum(adjust.id, me);
  const stillSame = await getContract(contract.id, me);
  assert.equal(moneyFromInput(String(stillSame.revised_contractual_amount)), effectiveBeforeAdjust);
  await acceptAddendum(adjust.id, me);
  const afterAdjust = await getContract(contract.id, me);
  assert.equal(
    moneyFromInput(String(afterAdjust.revised_contractual_amount)),
    moneyFromInput(sumMoney([effectiveBeforeAdjust, String(adjustDraft.pending_impact)]))
  );
  const remainingA = moneyFromInput(sumMoney([source.quantity, '-1']));
  const replaceAfterQty = await createAddendum({ contractId: contract.id, reason: 'replace after qty' }, me);
  await saveAddendumLines(
    replaceAfterQty.id,
    {
      lines: [
        {
          description: 'replace remaining',
          quantity: '2',
          unitPrice: '40',
          kind: 'replace',
          sourceLineId: source.id,
        },
      ],
    },
    me
  );
  const replaceAfterQtyDraft = await getAddendum(replaceAfterQty.id, me);
  const replaceAfterQtyImpact = computeAddendumImpact({
    kind: 'replace',
    quantity: '2',
    unitPrice: '40',
    sourceQuantity: remainingA,
    sourceUnitPrice: source.unit_price,
  });
  const replaceOriginalImpact = computeAddendumImpact({
    kind: 'replace',
    quantity: '2',
    unitPrice: '40',
    sourceQuantity: source.quantity,
    sourceUnitPrice: source.unit_price,
  });
  assert.equal(moneyFromInput(String(replaceAfterQtyDraft.pending_impact)), replaceAfterQtyImpact.lineSell);
  assert.notEqual(replaceAfterQtyImpact.lineSell, replaceOriginalImpact.lineSell);
  const repeatReplace = await createAddendum({ contractId: contract.id, reason: 'replace again' }, me);
  await assert.rejects(
    () =>
      saveAddendumLines(
        repeatReplace.id,
        {
          lines: [
            {
              description: 'replace again',
              quantity: '1',
              unitPrice: '10',
              kind: 'replace',
              sourceLineId: sourceB.id,
            },
          ],
        },
        me
      ),
    (err: unknown) => {
      assert.ok(err instanceof HttpError);
      assert.equal(err.status, 400);
      return true;
    }
  );
  const deductOne = await createAddendum({ contractId: contract.id, reason: 'deduct first' }, me);
  await saveAddendumLines(
    deductOne.id,
    { lines: [{ description: 'deduct', quantity: '1', unitPrice: sourceC.unit_price, kind: 'deduct', sourceLineId: sourceC.id }] },
    me
  );
  await approveAddendum(deductOne.id, me);
  const deductTwo = await createAddendum({ contractId: contract.id, reason: 'deduct second' }, me);
  await saveAddendumLines(
    deductTwo.id,
    { lines: [{ description: 'deduct', quantity: '1', unitPrice: sourceC.unit_price, kind: 'deduct', sourceLineId: sourceC.id }] },
    me
  );
  await approveAddendum(deductTwo.id, me);
  await acceptAddendum(deductOne.id, me);
  await assert.rejects(() => acceptAddendum(deductTwo.id, me), (err: unknown) => {
    assert.ok(err instanceof HttpError);
    assert.equal(err.status, 400);
    return true;
  });
  const pdf = await renderQuotationPdf(quote.id, me);
  assert.equal(pdf.buffer.subarray(0, 5).toString(), '%PDF-');
  assert.equal(pdf.buffer.includes(Buffer.from('material_cost')), false);
  const saved = await writePdfFixture(pdf.buffer, 'quotation-arabic-acceptance.pdf');
  assert.equal(existsSync(saved), true);
  const confirmed = await (await import('./quotes.ts')).confirmQuotesContract(contract.id, me);
  assert.equal(confirmed.status, 'confirmed');
  const conversion = await query(`select count(*)::int as n from public.lead_conversion_events where lead_id = $1::bigint`, [
    lead.rows[0].id,
  ]);
  assert.equal(conversion.rows[0].n, 1);
  const reused = await applyLeadCommercialConversion({ leadId: lead.rows[0].id, user: me, source: 'crm_legacy' });
  assert.equal(reused.reused, true);

  const acceptedFinancials = await query<{ selling_amount: string; cost_amount: string }>(
    `select selling_amount::text as selling_amount, cost_amount::text as cost_amount
       from public.contract_addenda
      where contract_id = $1::uuid and status in ('accepted', 'signed')
      order by addendum_no
      limit 1`,
    [contract.id]
  );
  assert.ok(acceptedFinancials.rows[0]);
  const acceptedSell = moneyFromInput(String(acceptedFinancials.rows[0].selling_amount));
  const acceptedCost = moneyFromInput(String(acceptedFinancials.rows[0].cost_amount));
  await query(
    `update public.contract_lines set cost_unit_price = 0, line_cost = 0
      where contract_id = $1::uuid and addendum_id is null`,
    [contract.id]
  );
  const peeked = await getContract(contract.id, me);
  assert.equal(peeked.costSnapshotReview, true);
  const stillZeroAfterGet = await query<{ n: string }>(
    `select count(*)::text as n from public.contract_lines
      where contract_id = $1::uuid and addendum_id is null and cost_unit_price = 0`,
    [contract.id]
  );
  assert.ok(Number(stillZeroAfterGet.rows[0].n) > 0);
  await createAddendum({ contractId: contract.id, reason: 'recover costs' }, me);
  const recovered = await getContract(contract.id, me);
  assert.equal(recovered.costSnapshotReview, false);
  const restoredCosts = await query<{ n: string }>(
    `select count(*)::text as n from public.contract_lines
      where contract_id = $1::uuid and addendum_id is null and cost_unit_price = 0`,
    [contract.id]
  );
  assert.equal(restoredCosts.rows[0].n, '0');
  const acceptedAfterRecover = await query<{ selling_amount: string; cost_amount: string }>(
    `select selling_amount::text as selling_amount, cost_amount::text as cost_amount
       from public.contract_addenda
      where contract_id = $1::uuid and status in ('accepted', 'signed')
      order by addendum_no
      limit 1`,
    [contract.id]
  );
  assert.equal(moneyFromInput(String(acceptedAfterRecover.rows[0].selling_amount)), acceptedSell);
  assert.equal(moneyFromInput(String(acceptedAfterRecover.rows[0].cost_amount)), acceptedCost);

  const sourceBoq = await query<{ boq_line_id: string }>(
    `select ql.boq_line_id::text as boq_line_id
       from public.contract_lines cl
       join public.customer_quote_lines ql on ql.id = cl.source_quote_line_id
      where cl.id = $1::uuid`,
    [source.id]
  );
  assert.ok(sourceBoq.rows[0]?.boq_line_id);
  await query(
    `insert into public.pricing_lines (
       version_id, boq_line_id, description, quantity, unit_cost, line_cost
     ) values ($1::uuid, $2::uuid, 'ambiguous-cost', 1, 999, 999)`,
    [version.id, sourceBoq.rows[0].boq_line_id]
  );
  await query(
    `update public.contract_lines set cost_unit_price = 0, line_cost = 0
      where contract_id = $1::uuid and addendum_id is null`,
    [contract.id]
  );
  const flagged = await getContract(contract.id, me);
  assert.equal(flagged.costSnapshotReview, true);
  const stillMissing = await query<{ n: string }>(
    `select count(*)::text as n from public.contract_lines
      where contract_id = $1::uuid and addendum_id is null and cost_unit_price = 0`,
    [contract.id]
  );
  assert.ok(Number(stillMissing.rows[0].n) > 0);
  const reviewAddendum = await createAddendum({ contractId: contract.id, reason: 'review cost' }, me);
  await assert.rejects(
    () =>
      saveAddendumLines(
        reviewAddendum.id,
        {
          lines: [
            {
              description: 'replace missing cost',
              quantity: '1',
              unitPrice: '10',
              kind: 'replace',
              sourceLineId: source.id,
            },
          ],
        },
        me
      ),
    (err: unknown) => {
      assert.ok(err instanceof HttpError);
      assert.equal(err.status, 400);
      return true;
    }
  );
  const acceptedUnchanged = await query<{ selling_amount: string; cost_amount: string }>(
    `select selling_amount::text as selling_amount, cost_amount::text as cost_amount
       from public.contract_addenda
      where contract_id = $1::uuid and status in ('accepted', 'signed')
      order by addendum_no
      limit 1`,
    [contract.id]
  );
  assert.equal(moneyFromInput(String(acceptedUnchanged.rows[0].selling_amount)), acceptedSell);
  assert.equal(moneyFromInput(String(acceptedUnchanged.rows[0].cost_amount)), acceptedCost);

  const reportBefore = await getReportSummary(me);
  const unconfirmed = await query<{ id: string }>(
    `insert into public.contracts (code, project_id, currency, status, contractual_amount)
     values ($1,$2::bigint,'EGP','approved',999999)
     returning id::text`,
    [`CNTU-${RUN}`, otherProject.rows[0].id]
  );
  const reportAfter = await getReportSummary(me);
  assert.equal(moneyFromInput(String(reportAfter.contractTotal || '0')), moneyFromInput(String(reportBefore.contractTotal || '0')));
  const dash = await getState(me);
  const dashMain = dash.projects.find((row) => row.id === `PRJ-${RUN}`);
  const dashOther = dash.projects.find((row) => row.id === `PRJ2-${RUN}`);
  assert.ok(dashMain);
  assert.equal(
    moneyFromInput(String(dashMain?.contract || '0')),
    moneyFromInput(String(contract.contractual_amount || '0'))
  );
  assert.equal(dashOther?.contract ?? null, null);

  const extraLead = await query<{ id: string }>(
    `insert into public.leads (
       code, ar_name, en_name, phone, phone_normalized, ar_loc, en_loc, area, ar_finish, en_finish,
       ar_emp, en_emp, status, follow_up, customer_id
     ) values ($1,'عميل2','Lead2','01000000002','01000000002','موقع','Site',80,'تشطيب','finishing','موظف','Staff','visit','2026-12-31',$2::uuid)
     returning id::text`,
    [`LED2-${RUN}`, customer.rows[0].id]
  );
  const kpi = await crmAnalytics({ from: '1970-01-01', to: '2999-12-31' }, me);
  assert.equal(kpi.funnelDenominator, kpi.totalLeadsInCohort);
  assert.equal(kpi.conversionCumulative.captured, kpi.totalLeadsInCohort);
  assert.equal(kpi.conversionCumulative.contracted, kpi.convertedLeadsInCohort);
  const newStage = (kpi.conversionFunnel as Array<{ status: string; count: number }>).find((row) => row.status === 'new');
  assert.ok(kpi.totalLeadsInCohort >= 2);
  assert.ok((newStage?.count || 0) < kpi.totalLeadsInCohort);

  const noSell = actor(userId, []);
  noSell.isRoot = false;
  noSell.effectivePermissions = ['pricing.read', 'quotations.read'];
  noSell.grants = noSell.effectivePermissions;
  const hidden = await (await import('./quotes.ts')).getPricingVersion(version.id, noSell);
  assert.equal((hidden.lines as Array<Record<string, unknown>>)[0].material_cost, undefined);
  assert.equal((hidden.lines as Array<Record<string, unknown>>)[0].selling_unit_price, undefined);

  await query(`delete from public.contract_lines where contract_id = any($1::uuid[])`, [[contract.id, unconfirmed.rows[0].id]]);
  await query(`delete from public.contract_addenda where contract_id = any($1::uuid[])`, [[contract.id, unconfirmed.rows[0].id]]);
  await query(`delete from public.customer_quote_lines where quote_id = $1::uuid`, [foreignQuote.rows[0].id]);
  await query(`delete from public.customer_quotes where id = $1::uuid`, [foreignQuote.rows[0].id]);
  await query(`delete from public.boq_lines where boq_version_id = $1::uuid`, [otherBoq.rows[0].id]);
  await query(`delete from public.boq_versions where id = $1::uuid`, [otherBoq.rows[0].id]);
  await query(`delete from public.customer_quote_decisions where quote_id = $1::uuid`, [quote.id]);
  await query(`delete from public.customer_communications where quote_id = $1::uuid`, [quote.id]);
  await query(`delete from public.customer_quote_lines where quote_id = $1::uuid`, [quote.id]);
  await query(`delete from public.contract_payment_stages where contract_id = $1::uuid`, [contract.id]);
  await query(`delete from public.contracts where id = any($1::uuid[])`, [[contract.id, unconfirmed.rows[0].id]]);
  await query(`delete from public.projects where id = $1::bigint`, [otherProject.rows[0].id]);
  await query(`delete from public.customer_quotes where id = $1::uuid`, [quote.id]);
  await query(`delete from public.pricing_lines where version_id = $1::uuid`, [version.id]);
  await query(`delete from public.pricing_versions where id = $1::uuid`, [version.id]);
  await query(`delete from public.pricing_request_events where request_id = $1::uuid`, [request.id]);
  await query(`delete from public.pricing_requests where id = $1::uuid`, [request.id]);
  await query(`delete from public.boq_lines where boq_version_id = $1::uuid`, [boq.rows[0].id]);
  await query(`delete from public.boq_versions where id = $1::uuid`, [boq.rows[0].id]);
  await query(`delete from public.lead_conversion_events where lead_id = $1::bigint`, [lead.rows[0].id]);
  await query(`delete from public.lead_status_history where lead_id = $1::bigint`, [lead.rows[0].id]);
  await query(`delete from public.customer_status_history where customer_id = $1::uuid`, [customer.rows[0].id]);
  await query(`update public.customers set first_conversion_lead_id = null, first_converted_at = null where id = $1::uuid`, [
    customer.rows[0].id,
  ]);
  await query(`update public.projects set lead_id = null, customer_id = null where id = $1::bigint`, [project.rows[0].id]);
  await query(`update public.leads set preliminary_project_id = null, converted_project_id = null where id = $1::bigint`, [
    lead.rows[0].id,
  ]);
  await query(`delete from public.projects where id = $1::bigint`, [project.rows[0].id]);
  await query(`delete from public.leads where id = any($1::bigint[])`, [[lead.rows[0].id, extraLead.rows[0].id]]);
  await query(`delete from public.customers where id = $1::uuid`, [customer.rows[0].id]);
  await query(`delete from public.users where id = $1::uuid`, [user2Id]);
  await detachIsolatedTestDatabase();
  console.log('quotes-flow tests passed');
}

main().catch(async (error) => {
  console.error(error);
  await detachIsolatedTestDatabase().catch(() => undefined);
  process.exit(1);
});
