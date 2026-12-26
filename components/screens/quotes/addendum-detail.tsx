'use client';

import { useMemo, useState } from 'react';
import { Button, StatusBadge } from '@/components/ui';
import type { Lang } from '@/lib/dyar-types';
import { moneyAdd, moneyFromInput, type Money } from '@/lib/money';
import { computePricingLine, sumMoney } from '@/lib/quotes-calc';
import { acceptAddendum, approveAddendum, saveAddendumLines } from '@/lib/quotes-api';
import { QuotesWorkflow, STATUS_LABELS, egpDisplay, qtyDisplay, quotesDate, statusLabel, tFor } from './quotes-ui';

type AddendumLine = {
  kind: string;
  description: string;
  quantity: string;
  unitPrice: string;
  costUnitPrice: string;
  lineSell: string;
};

function emptyLine(kind = 'add'): AddendumLine {
  return { kind, description: '', quantity: '1', unitPrice: '0', costUnitPrice: '0', lineSell: '' };
}

function signedQuantity(line: AddendumLine): string {
  const quantity = String(line.quantity || '0');
  if (line.kind === 'remove' && !quantity.startsWith('-')) return `-${quantity}`;
  return quantity;
}

function liveLineTotals(line: AddendumLine): { lineSell: Money; lineCost: Money } {
  try {
    const totals = computePricingLine({
      quantity: signedQuantity(line),
      materialCost: line.costUnitPrice || '0',
      laborCost: '0',
      otherCost: '0',
      sellingUnitPrice: line.unitPrice || '0',
      discountAmount: '0',
      taxAmount: '0',
    });
    return { lineSell: totals.lineSell, lineCost: totals.lineCost };
  } catch {
    return { lineSell: '0', lineCost: '0' };
  }
}

function asMoney(value: unknown): Money {
  try {
    return moneyFromInput(String(value ?? '0'));
  } catch {
    return '0';
  }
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
  const existing = ((row.lines as Array<Record<string, string>>) || []).map((line) => ({
    kind: Number(line.quantity) < 0 ? 'remove' : 'add',
    description: String(line.description || ''),
    quantity: String(Math.abs(Number(line.quantity || '0')) || line.quantity || ''),
    unitPrice: String(line.unit_price || ''),
    costUnitPrice: String(line.cost_unit_price || ''),
    lineSell: String(line.line_sell || ''),
  }));
  const [lines, setLines] = useState(existing.length ? existing : [emptyLine()]);
  const draft = status === 'draft';

  const updateLine = (index: number, patch: Partial<AddendumLine>) => {
    const next = lines.map((line, i) => (i === index ? { ...line, ...patch } : line));
    setLines(next);
    onDirty(true);
  };

  const live = useMemo(() => {
    const totals = lines.map(liveLineTotals);
    const sells = totals.map((item) => item.lineSell);
    const costs = totals.map((item) => item.lineCost);
    const additions = sumMoney(sells.filter((value) => !value.startsWith('-')));
    const deductions = sumMoney(sells.filter((value) => value.startsWith('-')));
    const net = sumMoney(sells);
    const internal = sumMoney(costs);
    const before = asMoney(row.contract_amount_before);
    let revised: Money = before;
    try {
      revised = moneyAdd(before, net);
    } catch {
      revised = before;
    }
    return { additions, deductions, net, internal, before, revised };
  }, [lines, row.contract_amount_before]);

  const additions = draft ? live.additions : asMoney(row.additions || row.selling_amount);
  const deductions = draft ? live.deductions : asMoney(row.deductions || '0');
  const net = draft ? live.net : asMoney(row.net_change || row.selling_amount);
  const revised = draft ? live.revised : asMoney(row.revised_amount || row.contract_amount_before);
  const showCost = Boolean(flags.costs || flags.costsUpdate);

  return (
    <div className="flex flex-col gap-6">
      <QuotesWorkflow
        lang={lang}
        currentId="planning"
        nextAction={
          status === 'draft'
            ? t('إدخال بنود الإضافة أو التخفيض ثم الاعتماد', 'Enter added or reduced items then approve')
            : status === 'approved'
              ? t('تسجيل قبول العميل — دون تعديل العقد الأصلي', 'Record customer acceptance — do not overwrite the original contract')
              : t('القيمة التعاقدية المعدلة تظهر بعد قبول العميل', 'The revised contractual value appears after customer acceptance')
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
            {can('contracts.approve') && (status === 'draft' || status === 'pending_approval') ? (
              <Button disabled={busy} onClick={() => onBusy(() => approveAddendum(String(row.id)), t('تم اعتماد الملحق', 'Addendum approved'))}>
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
            <dt>{t('قيمة العقد قبل التعديل', 'Contract value before')}</dt>
            <dd className="font-mono" dir="ltr">
              {egpDisplay(row.contract_amount_before, lang, { hidden: !flags.selling })}
            </dd>
          </div>
          <div>
            <dt>{t('صافي أثر الملحق', 'Net impact')}</dt>
            <dd className="font-mono" dir="ltr">
              {egpDisplay(net, lang, { hidden: !flags.selling })}
            </dd>
          </div>
          <div>
            <dt>{t('أثر الجدول (أيام)', 'Schedule impact (days)')}</dt>
            <dd className="font-mono" dir="ltr">
              {String(row.schedule_impact_days || '—')}
            </dd>
          </div>
        </dl>
        <div className="quotes-readonly">
          <span>{t('سبب الملحق', 'Reason')}</span>
          <p className="whitespace-pre-wrap font-body text-body-sm">{String(row.reason || row.customer_request_text || '—')}</p>
        </div>
        <p className="font-caption text-caption">
          {t('لا تدخل القيمة في الإجمالي التعاقدي إلا بعد قبول العميل.', 'Contractual totals change only after customer acceptance.')}
        </p>
      </section>

      {flags.selling || showCost ? (
        <section className="quotes-kpis quotes-kpis-4">
          {flags.selling ? (
            <>
              <article className="rounded-md border border-outline-variant bg-surface p-4">
                <span className="font-caption text-caption">{t('قيمة العقد الأساسي', 'Base contract value')}</span>
                <p className="font-mono text-headline-sm" dir="ltr">
                  {egpDisplay(live.before, lang)}
                </p>
              </article>
              <article className="rounded-md border border-outline-variant bg-surface p-4">
                <span className="font-caption text-caption">{t('مجموع الإضافات', 'Additions')}</span>
                <p className="font-mono text-headline-sm text-success" dir="ltr">
                  {egpDisplay(additions, lang)}
                </p>
              </article>
              <article className="rounded-md border border-outline-variant bg-surface p-4">
                <span className="font-caption text-caption">{t('مجموع التخفيضات', 'Deductions')}</span>
                <p className="font-mono text-headline-sm text-danger" dir="ltr">
                  {egpDisplay(deductions, lang)}
                </p>
              </article>
              <article className="rounded-md border border-primary bg-primary-container/10 p-4">
                <span className="font-caption text-caption">{t('قيمة العقد بعد الملحق', 'Contract value after addendum')}</span>
                <p className="font-mono text-headline-sm text-primary" dir="ltr">
                  {egpDisplay(revised, lang)}
                </p>
              </article>
            </>
          ) : null}
          {showCost ? (
            <article className="rounded-md border border-outline-variant bg-surface p-4">
              <span className="font-caption text-caption">{t('التكلفة الداخلية للملحق', 'Addendum internal cost')}</span>
              <p className="font-mono text-headline-sm" dir="ltr">
                {egpDisplay(draft ? live.internal : asMoney(row.cost_amount), lang)}
              </p>
            </article>
          ) : null}
        </section>
      ) : null}

      {draft && can('contracts.manage') ? (
        <article className="flex flex-col gap-3 rounded-md border border-outline-variant bg-surface">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant px-4 py-3">
            <h2 className="font-headline text-headline-sm">{t('محرر بنود الملحق', 'Addendum line editor')}</h2>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                type="button"
                onClick={() => {
                  setLines([...lines, emptyLine('add')]);
                  onDirty(true);
                }}
              >
                {t('+ بند إضافة', '+ Addition')}
              </Button>
              <Button
                variant="outline"
                size="sm"
                type="button"
                onClick={() => {
                  setLines([...lines, emptyLine('remove')]);
                  onDirty(true);
                }}
              >
                {t('+ بند تخفيض', '+ Deduction')}
              </Button>
            </div>
          </header>
          <div className="quotes-sheet-wrap px-0">
            <table className="quotes-sheet quotes-addendum-sheet">
              <thead>
                <tr>
                  <th>{t('النوع', 'Type')}</th>
                  <th>{t('الوصف', 'Description')}</th>
                  <th>{t('الكمية', 'Qty')}</th>
                  {flags.sellingUpdate ? <th>{t('سعر الوحدة', 'Unit price')}</th> : null}
                  {flags.costsUpdate ? <th>{t('تكلفة داخلية للوحدة', 'Internal unit cost')}</th> : null}
                  {flags.selling ? <th>{t('إجمالي البيع', 'Selling total')}</th> : null}
                  {showCost ? <th>{t('إجمالي التكلفة', 'Internal total')}</th> : null}
                  <th>{t('حذف', 'Remove')}</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((line, index) => (
                  <tr key={index}>
                    <td>
                      <select
                        className="quotes-sheet-select"
                        aria-label={t('النوع', 'Type')}
                        value={line.kind}
                        onChange={(event) => updateLine(index, { kind: event.target.value })}
                      >
                        <option value="add">{t('إضافة', 'Addition')}</option>
                        <option value="remove">{t('تخفيض / حذف', 'Reduction')}</option>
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
                      <input
                        aria-label={t('الكمية', 'Qty')}
                        value={line.quantity}
                        onChange={(event) => updateLine(index, { quantity: event.target.value })}
                      />
                    </td>
                    {flags.sellingUpdate ? (
                      <td>
                        <input
                          aria-label={t('سعر الوحدة', 'Unit price')}
                          value={line.unitPrice}
                          onChange={(event) => updateLine(index, { unitPrice: event.target.value })}
                        />
                      </td>
                    ) : null}
                    {flags.costsUpdate ? (
                      <td>
                        <input
                          aria-label={t('تكلفة داخلية', 'Internal cost')}
                          value={line.costUnitPrice}
                          onChange={(event) => updateLine(index, { costUnitPrice: event.target.value })}
                        />
                      </td>
                    ) : null}
                    {flags.selling ? (
                      <td className="font-mono font-bold" dir="ltr">
                        {egpDisplay(liveLineTotals(line).lineSell, lang)}
                      </td>
                    ) : null}
                    {showCost ? (
                      <td className="font-mono font-bold" dir="ltr">
                        {egpDisplay(liveLineTotals(line).lineCost, lang)}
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
                          onDirty(true);
                        }}
                      >
                        {t('حذف', 'Delete')}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-col gap-3 px-4 pb-4">
            <p className="font-caption text-caption">
              {t('تجاوز التكلفة الداخلية لا يُحوَّل تلقائياً إلى دين على العميل.', 'Internal cost overruns do not automatically become customer debt.')}
            </p>
            <Button
              disabled={busy}
              onClick={() =>
                onBusy(
                  async () => {
                    await saveAddendumLines(
                      String(row.id),
                      lines.map((line) => ({
                        description: line.description,
                        quantity: signedQuantity(line),
                        unitPrice: line.unitPrice,
                        costUnitPrice: line.costUnitPrice,
                      }))
                    );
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
            <h2 className="font-headline text-headline-sm">{t('ملخص التعديلات المعتمدة', 'Approved amendment summary')}</h2>
          </header>
          <table className="quotes-sheet">
            <thead>
              <tr>
                <th>{t('البند', 'Item')}</th>
                <th>{t('الكمية', 'Qty')}</th>
                {flags.selling ? <th>{t('القيمة', 'Amount')}</th> : null}
              </tr>
            </thead>
            <tbody>
              {existing.length === 0 ? (
                <tr>
                  <td colSpan={3} className="px-3 py-4">
                    {t('لا بنود محفوظة', 'No saved lines')}
                  </td>
                </tr>
              ) : (
                existing.map((line, index) => (
                  <tr key={index}>
                    <td className="whitespace-normal">{line.description}</td>
                    <td className="font-mono" dir="ltr">
                      {qtyDisplay(line.quantity)}
                    </td>
                    {flags.selling ? (
                      <td className="font-mono" dir="ltr">
                        {egpDisplay(line.lineSell || line.unitPrice, lang)}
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
