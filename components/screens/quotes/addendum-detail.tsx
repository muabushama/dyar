'use client';

import { useMemo, useState } from 'react';
import { Button, StatusBadge, TextAreaField } from '@/components/ui';
import type { Lang } from '@/lib/dyar-types';
import { moneyAdd, moneyFromInput, type Money } from '@/lib/money';
import { computeAddendumImpact, sumMoney, type AddendumKind } from '@/lib/quotes-calc';
import { acceptAddendum, approveAddendum, saveAddendumLines } from '@/lib/quotes-api';
import { QuotesWorkflow, STATUS_LABELS, egpDisplay, qtyDisplay, quotesDate, statusLabel, tFor } from './quotes-ui';

type AddendumLine = {
  kind: AddendumKind;
  description: string;
  quantity: string;
  unitPrice: string;
  costUnitPrice: string;
  uomId: string;
  sourceId: string;
};

type SourceItem = {
  id: string;
  origin: string;
  description: string;
  quantity: string;
  unit_price: string;
  cost_unit_price?: string;
  uom_id?: string;
  uom_code?: string;
  item_code?: string;
};

function compactLabel(value: string, max = 56) {
  const text = value.replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max).trimEnd()}…`;
}

function sourceLabel(item: SourceItem) {
  const code = String(item.item_code || '').trim();
  const uom = String(item.uom_code || '').trim();
  const desc = compactLabel(item.description || '');
  return [code, desc, uom ? `(${uom})` : ''].filter(Boolean).join(' ');
}

const KINDS: AddendumKind[] = ['add', 'deduct', 'qty_adjust', 'replace'];

function emptyLine(kind: AddendumKind = 'add'): AddendumLine {
  return { kind, description: '', quantity: '1', unitPrice: '0', costUnitPrice: '0', uomId: '', sourceId: '' };
}

function asKind(value: unknown): AddendumKind {
  const kind = String(value || 'add');
  return KINDS.includes(kind as AddendumKind) ? (kind as AddendumKind) : Number(value) < 0 ? 'deduct' : 'add';
}

function asMoney(value: unknown): Money {
  try {
    return moneyFromInput(String(value ?? '0'));
  } catch {
    return '0';
  }
}

function liveImpact(line: AddendumLine, source: SourceItem | undefined) {
  try {
    return computeAddendumImpact({
      kind: line.kind,
      quantity: line.quantity,
      unitPrice: line.unitPrice || '0',
      costUnitPrice: line.costUnitPrice || '0',
      sourceQuantity: source?.quantity,
      sourceUnitPrice: source?.unit_price,
      sourceCostUnitPrice: source?.cost_unit_price,
    });
  } catch {
    return { quantity: '0', lineSell: '0' as Money, lineCost: '0' as Money, estimatedProfit: '0' as Money };
  }
}

function lineInvalid(line: AddendumLine) {
  const started = Boolean(line.description.trim() || line.sourceId || line.kind !== 'add');
  if (!started) return false;
  if (!line.description.trim() || !String(line.quantity).trim()) return true;
  if (line.kind !== 'add' && !line.sourceId) return true;
  return false;
}

export function AddendumDetail({
  lang,
  row,
  can,
  busy,
  onBusy,
  onDirty,
}: {
  lang: Lang;
  row: Record<string, unknown>;
  can: (code: string) => boolean;
  busy: boolean;
  onBusy: (fn: () => Promise<unknown>, ok: string, after?: (result: unknown) => void) => void;
  onDirty: (dirty: boolean) => void;
}) {
  const t = tFor(lang);
  const status = String(row.status || '');
  const flags = (row.financial || {}) as Record<string, boolean>;
  const sourceItems = ((row.source_items as SourceItem[]) || []).map((item) => ({
    ...item,
    id: String(item.id),
    origin: String(item.origin || 'contract'),
    description: String(item.description || ''),
    quantity: String(item.quantity || '0'),
    unit_price: String(item.unit_price || '0'),
    cost_unit_price: String(item.cost_unit_price || '0'),
    uom_id: String(item.uom_id || ''),
    uom_code: String(item.uom_code || ''),
    item_code: String(item.item_code || ''),
  }));
  const uoms = ((row.uoms as Array<{ id: string; code: string; name: string }>) || []).map((uom) => ({
    id: String(uom.id),
    code: String(uom.code || ''),
    name: String(uom.name || ''),
  }));
  const existing = ((row.lines as Array<Record<string, string>>) || []).map((line) => ({
    kind: asKind(line.adjustment_kind || line.quantity),
    description: String(line.description || ''),
    quantity: String(line.quantity || ''),
    unitPrice: String(line.unit_price || ''),
    costUnitPrice: String(line.cost_unit_price || ''),
    uomId: String(line.uom_id || ''),
    sourceId: String(line.source_line_id || line.source_quote_line_id || ''),
  }));
  const [lines, setLines] = useState(existing.length ? existing : [emptyLine()]);
  const [scheduleDays, setScheduleDays] = useState(String(row.schedule_impact_days ?? '0'));
  const [paymentImpact, setPaymentImpact] = useState(String(row.payment_schedule_impact || ''));
  const [dirty, setDirty] = useState(false);
  const draft = status === 'draft';
  const showCost = Boolean(flags.costs || flags.costsUpdate);
  const showProfit = Boolean(flags.profits);

  const markDirty = () => {
    setDirty(true);
    onDirty(true);
  };

  const updateLine = (index: number, patch: Partial<AddendumLine>) => {
    setLines(lines.map((line, i) => (i === index ? { ...line, ...patch } : line)));
    markDirty();
  };

  const applySource = (index: number, sourceId: string) => {
    const source = sourceItems.find((item) => item.id === sourceId);
    const line = lines[index];
    if (!source) {
      updateLine(index, { sourceId });
      return;
    }
    updateLine(index, {
      sourceId,
      description: line.description || source.description,
      unitPrice: source.unit_price || line.unitPrice,
      costUnitPrice: source.cost_unit_price || line.costUnitPrice,
      uomId: source.uom_id || line.uomId,
      quantity: line.kind === 'replace' ? source.quantity : line.quantity,
    });
  };

  const live = useMemo(() => {
    const totals = lines.map((line) => liveImpact(line, sourceItems.find((item) => item.id === line.sourceId)));
    const sells = totals.map((item) => item.lineSell);
    const costs = totals.map((item) => item.lineCost);
    const pending = sumMoney(sells);
    const internal = sumMoney(costs);
    const original = asMoney(row.original_amount || row.contract_amount_before);
    const effective = asMoney(row.effective_amount || row.contract_amount_before);
    let projected: Money = effective;
    try {
      projected = moneyAdd(effective, pending);
    } catch {
      projected = effective;
    }
    return { pending, internal, original, effective, projected, profit: sumMoney(totals.map((item) => item.estimatedProfit)) };
  }, [lines, row.contract_amount_before, row.effective_amount, row.original_amount, sourceItems]);

  const pending = draft ? live.pending : asMoney(row.pending_impact || row.selling_amount);
  const projected = draft ? live.projected : asMoney(row.projected_amount);
  const original = live.original;
  const effective = live.effective;
  const invalid = lines.some(lineInvalid) || lines.every((line) => !line.description.trim());
  const canApprove = can('contracts.approve') && (status === 'draft' || status === 'pending_approval');
  const approveBlocked = busy || dirty || invalid || existing.length === 0;

  const kindLabel = (kind: AddendumKind) =>
    ({
      add: t('إضافة', 'Addition'),
      deduct: t('تخفيض', 'Deduction'),
      qty_adjust: t('تعديل كمية', 'Quantity adjustment'),
      replace: t('استبدال', 'Replacement'),
    })[kind];

  return (
    <div className="flex flex-col gap-6">
      <QuotesWorkflow
        lang={lang}
        currentId="planning"
        nextAction={
          status === 'draft'
            ? t('حفظ البنود ثم اعتماد الإدارة ثم قبول العميل', 'Save lines, then management approval, then customer acceptance')
            : status === 'approved'
              ? t('تسجيل قبول العميل — دون تعديل العقد الأصلي', 'Record customer acceptance — do not overwrite the original contract')
              : t('القيمة النافذة تتغير فقط بعد قبول العميل', 'The effective amount changes only after customer acceptance')
        }
      />
      <section className="flex flex-col gap-4 rounded-md border border-outline-variant bg-surface p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-headline text-headline-md">
              {t('ملحق عقد رقم:', 'Contract addendum no:')} {String(row.addendum_no || '')}
            </h1>
            <StatusBadge tone={STATUS_LABELS[status]?.tone || 'neutral'}>{statusLabel(status, lang)}</StatusBadge>
          </div>
          <div className="flex flex-wrap gap-2">
            {canApprove ? (
              <Button
                disabled={approveBlocked}
                title={
                  dirty
                    ? t('احفظ البنود قبل الاعتماد', 'Save lines before approval')
                    : invalid
                      ? t('أكمل البنود الصحيحة قبل الاعتماد', 'Fix invalid lines before approval')
                      : existing.length === 0
                        ? t('لا يمكن الاعتماد بدون بنود محفوظة', 'Cannot approve without saved lines')
                        : undefined
                }
                onClick={() => onBusy(() => approveAddendum(String(row.id)), t('تم اعتماد الملحق', 'Addendum approved'))}
              >
                {t('اعتماد الملحق', 'Approve addendum')}
              </Button>
            ) : null}
            {can('contracts.approve') && status === 'approved' ? (
              <Button disabled={busy} onClick={() => onBusy(() => acceptAddendum(String(row.id)), t('قَبِل العميل الملحق', 'Addendum accepted'))}>
                {t('تسجيل قبول العميل', 'Record customer acceptance')}
              </Button>
            ) : null}
          </div>
        </div>
        <dl className="quotes-meta-stack">
          <div>
            <dt>{t('العقد المرتبط', 'Linked contract')}</dt>
            <dd className="font-mono" dir="ltr">
              {String(row.contract_code || '—')}
            </dd>
          </div>
          <div>
            <dt>{t('المشروع', 'Project')}</dt>
            <dd className="font-mono" dir="ltr">
              {String(row.project_code || '—')}
            </dd>
          </div>
          <div>
            <dt>{t('العميل', 'Customer')}</dt>
            <dd>{String(row.customer_name || '—')}</dd>
          </div>
          <div>
            <dt>{t('قيمة العقد الأصلية', 'Original contract value')}</dt>
            <dd className="font-mono quotes-amount" dir="ltr">
              {egpDisplay(original, lang, { hidden: !flags.selling })}
            </dd>
          </div>
          <div>
            <dt>{t('القيمة النافذة الحالية', 'Current effective value')}</dt>
            <dd className="font-mono quotes-amount" dir="ltr">
              {egpDisplay(effective, lang, { hidden: !flags.selling })}
            </dd>
          </div>
          <div>
            <dt>{t('أثر الملحق المعلّق', 'Pending addendum impact')}</dt>
            <dd className="font-mono quotes-amount" dir="ltr">
              {egpDisplay(pending, lang, { hidden: !flags.selling })}
            </dd>
          </div>
        </dl>
        <div className="quotes-readonly">
          <span>{t('سبب الملحق', 'Reason')}</span>
          <p className="whitespace-pre-wrap font-body text-body-sm">{String(row.reason || row.customer_request_text || '—')}</p>
        </div>
        {draft && can('contracts.manage') ? (
          <div className="quotes-form-grid">
            <label className="flex flex-col gap-1">
              <span className="font-caption text-caption">{t('أثر الجدول (أيام)', 'Schedule impact (days)')}</span>
              <input
                className="quotes-sheet-select"
                dir="ltr"
                value={scheduleDays}
                onChange={(event) => {
                  setScheduleDays(event.target.value);
                  markDirty();
                }}
              />
            </label>
            <div className="md:col-span-2">
              <TextAreaField
                label={t('أثر جدول الدفعات', 'Payment schedule impact')}
                rows={3}
                value={paymentImpact}
                onChange={(event) => {
                  setPaymentImpact(event.target.value);
                  markDirty();
                }}
              />
            </div>
          </div>
        ) : (
          <dl className="quotes-meta-stack">
            <div>
              <dt>{t('أثر الجدول (أيام)', 'Schedule impact (days)')}</dt>
              <dd className="font-mono" dir="ltr">
                {String(row.schedule_impact_days || '—')}
              </dd>
            </div>
            <div>
              <dt>{t('أثر جدول الدفعات', 'Payment schedule impact')}</dt>
              <dd className="whitespace-pre-wrap">{String(row.payment_schedule_impact || '—')}</dd>
            </div>
          </dl>
        )}
        <p className="font-caption text-caption">
          {t('المسودات لا تغيّر القيمة التعاقدية النافذة. التطبيق بعد اعتماد الإدارة وقبول العميل فقط.', 'Drafts never change the effective contractual amount. Application requires management approval and customer acceptance.')}
        </p>
      </section>

      {flags.selling || showCost || showProfit ? (
        <>
          {flags.selling ? (
            <section className="quotes-kpis-4">
              <article className="rounded-md border border-outline-variant bg-surface p-4">
                <span className="font-caption text-caption">{t('قيمة العقد الأصلية', 'Original contract value')}</span>
                <p className="quotes-amount font-mono text-headline-sm" dir="ltr">
                  {egpDisplay(original, lang)}
                </p>
              </article>
              <article className="rounded-md border border-outline-variant bg-surface p-4">
                <span className="font-caption text-caption">{t('القيمة النافذة الحالية', 'Current effective value')}</span>
                <p className="quotes-amount font-mono text-headline-sm" dir="ltr">
                  {egpDisplay(effective, lang)}
                </p>
              </article>
              <article className="rounded-md border border-outline-variant bg-surface p-4">
                <span className="font-caption text-caption">{t('أثر الملحق المعلّق', 'Pending addendum impact')}</span>
                <p className="quotes-amount font-mono text-headline-sm text-primary" dir="ltr">
                  {egpDisplay(pending, lang)}
                </p>
              </article>
              <article className="rounded-md border border-primary bg-primary-container/10 p-4">
                <span className="font-caption text-caption">{t('القيمة المتوقعة بعد القبول', 'Projected revised value')}</span>
                <p className="quotes-amount font-mono text-headline-sm text-primary" dir="ltr">
                  {egpDisplay(projected, lang)}
                </p>
              </article>
            </section>
          ) : null}
          {showCost || showProfit ? (
            <section className="quotes-kpis-2">
              {showCost ? (
                <article className="rounded-md border border-outline-variant bg-surface p-4">
                  <span className="font-caption text-caption">{t('التكلفة الداخلية للملحق', 'Addendum internal cost')}</span>
                  <p className="quotes-amount font-mono text-headline-sm" dir="ltr">
                    {egpDisplay(draft ? live.internal : asMoney(row.cost_amount), lang)}
                  </p>
                </article>
              ) : null}
              {showProfit ? (
                <article className="rounded-md border border-outline-variant bg-surface p-4">
                  <span className="font-caption text-caption">{t('الربح التقديري للملحق', 'Estimated addendum profit')}</span>
                  <p className="quotes-amount font-mono text-headline-sm" dir="ltr">
                    {egpDisplay(draft ? live.profit : asMoney(row.estimated_profit), lang)}
                  </p>
                </article>
              ) : null}
            </section>
          ) : null}
        </>
      ) : null}

      {draft && can('contracts.manage') ? (
        <article className="flex flex-col gap-3 rounded-md border border-outline-variant bg-surface">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant px-4 py-3">
            <h2 className="font-headline text-headline-sm">{t('محرر بنود الملحق', 'Addendum line editor')}</h2>
            <div className="flex flex-wrap gap-2">
              {KINDS.map((kind) => (
                <Button
                  key={kind}
                  variant="outline"
                  size="sm"
                  type="button"
                  onClick={() => {
                    setLines([...lines, emptyLine(kind)]);
                    markDirty();
                  }}
                >
                  + {kindLabel(kind)}
                </Button>
              ))}
            </div>
          </header>
          <div className="quotes-sheet-wrap px-0">
            <table className="quotes-sheet quotes-addendum-sheet">
              <thead>
                <tr>
                  <th>{t('النوع', 'Type')}</th>
                  <th>{t('البند الأصلي', 'Original item')}</th>
                  <th className="quotes-desc">{t('الوصف', 'Description')}</th>
                  <th>{t('وحدة القياس', 'UOM')}</th>
                  <th className="quotes-num">{t('الكمية', 'Qty')}</th>
                  {flags.sellingUpdate ? <th className="quotes-num">{t('سعر الوحدة', 'Unit price')}</th> : null}
                  {flags.costsUpdate ? <th className="quotes-num">{t('تكلفة داخلية للوحدة', 'Internal unit cost')}</th> : null}
                  {flags.selling ? <th className="quotes-num">{t('أثر البيع', 'Selling impact')}</th> : null}
                  {showCost ? <th className="quotes-num">{t('أثر التكلفة', 'Cost impact')}</th> : null}
                  <th>{t('حذف', 'Remove')}</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((line, index) => {
                  const source = sourceItems.find((item) => item.id === line.sourceId);
                  const impact = liveImpact(line, source);
                  return (
                    <tr key={index} className={lineInvalid(line) ? 'quotes-line-invalid' : undefined}>
                      <td>
                        <select
                          className="quotes-sheet-select"
                          aria-label={t('النوع', 'Type')}
                          value={line.kind}
                          onChange={(event) => updateLine(index, { kind: event.target.value as AddendumKind })}
                        >
                          {KINDS.map((kind) => (
                            <option key={kind} value={kind}>
                              {kindLabel(kind)}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="quotes-sheet-source">
                        <select
                          className="quotes-sheet-select"
                          aria-label={t('البند الأصلي', 'Original item')}
                          title={source?.description || undefined}
                          value={line.sourceId}
                          onChange={(event) => applySource(index, event.target.value)}
                        >
                          <option value="">{line.kind === 'add' ? t('بدون ربط', 'Unlinked') : t('اختر بنداً', 'Select item')}</option>
                          {sourceItems.map((item) => (
                            <option key={`${item.origin}-${item.id}`} value={item.id} title={item.description}>
                              {sourceLabel(item)}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="quotes-sheet-desc">
                        <input
                          aria-label={t('الوصف', 'Description')}
                          value={line.description}
                          onChange={(event) => updateLine(index, { description: event.target.value })}
                        />
                      </td>
                      <td>
                        <select
                          className="quotes-sheet-select"
                          aria-label={t('وحدة القياس', 'UOM')}
                          value={line.uomId}
                          onChange={(event) => updateLine(index, { uomId: event.target.value })}
                        >
                          <option value="">{t('—', '—')}</option>
                          {uoms.map((uom) => (
                            <option key={uom.id} value={uom.id}>
                              {uom.code}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="quotes-num">
                        <input
                          dir="ltr"
                          aria-label={t('الكمية', 'Qty')}
                          value={line.quantity}
                          onChange={(event) => updateLine(index, { quantity: event.target.value })}
                        />
                      </td>
                      {flags.sellingUpdate ? (
                        <td className="quotes-num">
                          <input
                            dir="ltr"
                            aria-label={t('سعر الوحدة', 'Unit price')}
                            value={line.unitPrice}
                            onChange={(event) => updateLine(index, { unitPrice: event.target.value })}
                          />
                        </td>
                      ) : null}
                      {flags.costsUpdate ? (
                        <td className="quotes-num">
                          <input
                            dir="ltr"
                            aria-label={t('تكلفة داخلية', 'Internal cost')}
                            value={line.costUnitPrice}
                            onChange={(event) => updateLine(index, { costUnitPrice: event.target.value })}
                          />
                        </td>
                      ) : null}
                      {flags.selling ? (
                        <td className="quotes-num quotes-amount font-mono font-bold" dir="ltr">
                          {egpDisplay(impact.lineSell, lang)}
                        </td>
                      ) : null}
                      {showCost ? (
                        <td className="quotes-num quotes-amount font-mono font-bold" dir="ltr">
                          {egpDisplay(impact.lineCost, lang)}
                        </td>
                      ) : null}
                      <td className="quotes-sheet-actions">
                        <Button
                          variant="ghost"
                          size="sm"
                          type="button"
                          disabled={lines.length === 1}
                          onClick={() => {
                            const next = lines.filter((_, i) => i !== index);
                            setLines(next.length ? next : [emptyLine()]);
                            markDirty();
                          }}
                        >
                          {t('حذف', 'Delete')}
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-col gap-3 px-4 pb-4">
            <p className="font-caption text-caption">
              {sourceItems.length
                ? t(
                    'للتخفيض وتعديل الكمية والاستبدال يجب ربط البند بأصل تعاقدي. تجاوز التكلفة الداخلية لا يُحوَّل تلقائياً إلى دين على العميل.',
                    'Deduction, quantity adjustment, and replacement require a linked original item. Internal cost overruns do not become customer debt.'
                  )
                : t(
                    'لا توجد بنود أصلية للربط على هذا العقد. يمكن إضافة بند جديد دون ربط، أو راجع بنود العرض/المقايسة المرتبطة.',
                    'No original items are available to link on this contract. You can add an unlinked new item, or check the linked quotation/BOQ lines.'
                  )}
            </p>
            <Button
              disabled={busy || invalid}
              onClick={() =>
                onBusy(
                  async () => {
                    await saveAddendumLines(
                      String(row.id),
                      lines.map((line) => {
                        const source = sourceItems.find((item) => item.id === line.sourceId);
                        const quoteSource = source?.origin === 'quote';
                        const boqSource = source?.origin === 'boq';
                        return {
                          description: line.description,
                          quantity: line.quantity,
                          unitPrice: line.unitPrice,
                          costUnitPrice: line.costUnitPrice,
                          kind: line.kind,
                          uomId: line.uomId || null,
                          sourceLineId: line.sourceId && !quoteSource && !boqSource ? line.sourceId : null,
                          sourceQuoteLineId: line.sourceId && quoteSource ? line.sourceId : null,
                          sourceBoqLineId: line.sourceId && boqSource ? line.sourceId : null,
                        };
                      }),
                      { scheduleImpactDays: scheduleDays, paymentScheduleImpact: paymentImpact }
                    );
                    setDirty(false);
                    onDirty(false);
                  },
                  t('حُفظت بنود الملحق', 'Addendum lines saved')
                )
              }
            >
              {t('حفظ البنود', 'Save lines')}
            </Button>
          </div>
        </article>
      ) : (
        <article className="overflow-x-auto rounded-md border border-outline-variant bg-surface">
          <header className="border-b border-outline-variant px-4 py-3">
            <h2 className="font-headline text-headline-sm">{t('ملخص التعديلات', 'Amendment summary')}</h2>
          </header>
          <table className="quotes-sheet quotes-addendum-sheet">
            <thead>
              <tr>
                <th>{t('النوع', 'Type')}</th>
                <th>{t('البند', 'Item')}</th>
                <th>{t('وحدة القياس', 'UOM')}</th>
                <th className="quotes-num">{t('الكمية', 'Qty')}</th>
                {flags.selling ? <th className="quotes-num">{t('الأثر', 'Impact')}</th> : null}
              </tr>
            </thead>
            <tbody>
              {existing.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3 py-4">
                    {t('لا بنود محفوظة', 'No saved lines')}
                  </td>
                </tr>
              ) : (
                existing.map((line, index) => (
                  <tr key={index}>
                    <td>{kindLabel(line.kind)}</td>
                    <td className="whitespace-normal">{line.description}</td>
                    <td>{uoms.find((uom) => uom.id === line.uomId)?.code || '—'}</td>
                    <td className="quotes-num quotes-amount font-mono" dir="ltr">
                      {qtyDisplay(line.quantity)}
                    </td>
                    {flags.selling ? (
                      <td className="quotes-num quotes-amount font-mono" dir="ltr">
                        {egpDisplay((row.lines as Array<Record<string, string>>)[index]?.line_sell || line.unitPrice, lang)}
                      </td>
                    ) : null}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </article>
      )}

      <article className="rounded-md border border-outline-variant bg-surface p-6">
        <h2 className="font-headline text-headline-sm">{t('سجل الاعتماد', 'Approval history')}</h2>
        <ul className="mt-3 flex flex-col gap-2">
          <li className="font-body text-body-sm">
            {t('أُنشئ', 'Created')} · {quotesDate(row.created_at, lang)}
          </li>
          {row.approved_at ? (
            <li className="font-body text-body-sm">
              {t('اعتُمد', 'Approved')} · {quotesDate(row.approved_at, lang)}
            </li>
          ) : null}
          {row.accepted_at ? (
            <li className="font-body text-body-sm">
              {t('قَبِل العميل', 'Customer accepted')} · {quotesDate(row.accepted_at, lang)}
            </li>
          ) : null}
        </ul>
        <p className="mt-3 font-caption text-caption text-on-surface-variant">{t('لا مستندات مرفقة بعد.', 'No attached documents yet.')}</p>
      </article>
    </div>
  );
}
