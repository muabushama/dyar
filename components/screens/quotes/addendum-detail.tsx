'use client';

import { useState } from 'react';
import { Button, SelectField, StatusBadge, TextField } from '@/components/ui';
import type { Lang } from '@/lib/dyar-types';
import { acceptAddendum, approveAddendum, saveAddendumLines } from '@/lib/quotes-api';
import { QuotesWorkflow, STATUS_LABELS, egpDisplay, qtyDisplay, quotesDate, statusLabel, tFor } from './quotes-ui';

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
  const [lines, setLines] = useState(existing.length ? existing : [{ kind: 'add', description: '', quantity: '1', unitPrice: '0', costUnitPrice: '0', lineSell: '' }]);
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
      <section className="flex flex-wrap items-start justify-between gap-4 rounded-md border border-outline-variant bg-surface p-6">
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-headline text-headline-md">{t('ملحق عقد رقم:', 'Contract addendum no:')} {String(row.addendum_no || '')}</h1>
            <StatusBadge tone={STATUS_LABELS[status]?.tone || 'neutral'}>{statusLabel(status, lang)}</StatusBadge>
          </div>
          <dl className="quotes-dl">
            <div><dt>{t('العقد المرتبط', 'Linked contract')}</dt><dd className="font-mono" dir="ltr">{String(row.contract_code || '—')}</dd></div>
            <div><dt>{t('المشروع', 'Project')}</dt><dd className="font-mono" dir="ltr">{String(row.project_code || '—')}</dd></div>
            <div><dt>{t('العميل', 'Customer')}</dt><dd>{String(row.customer_name || '—')}</dd></div>
            <div>
              <dt>{t('قيمة العقد قبل التعديل', 'Contract value before')}</dt>
              <dd className="font-mono" dir="ltr">{egpDisplay(row.contract_amount_before, lang, { hidden: !flags.selling })}</dd>
            </div>
            <div>
              <dt>{t('صافي أثر الملحق', 'Net impact')}</dt>
              <dd className="font-mono" dir="ltr">{egpDisplay(row.selling_amount, lang, { hidden: !flags.selling })}</dd>
            </div>
            <div>
              <dt>{t('أثر الجدول (أيام)', 'Schedule impact (days)')}</dt>
              <dd className="font-mono" dir="ltr">{String(row.schedule_impact_days || '—')}</dd>
            </div>
          </dl>
          <div className="quotes-readonly">
            <span>{t('سبب الملحق', 'Reason')}</span>
            <p className="whitespace-pre-wrap font-body text-body-sm">{String(row.reason || row.customer_request_text || '—')}</p>
          </div>
          <p className="font-caption text-caption">{t('لا تدخل القيمة في الإجمالي التعاقدي إلا بعد قبول العميل.', 'Contractual totals change only after customer acceptance.')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {can('contracts.approve') && (status === 'draft' || status === 'pending_approval') ? (
            <Button disabled={busy} onClick={() => onBusy(() => approveAddendum(String(row.id)), t('تم اعتماد الملحق', 'Addendum approved'))}>{t('اعتماد الملحق', 'Approve addendum')}</Button>
          ) : null}
          {can('contracts.approve') && status === 'approved' ? (
            <Button disabled={busy} onClick={() => onBusy(() => acceptAddendum(String(row.id)), t('قَبِل العميل الملحق', 'Addendum accepted'))}>{t('تسجيل قبول العميل', 'Record customer acceptance')}</Button>
          ) : null}
        </div>
      </section>

      {status !== 'draft' ? (
        <section className="quotes-kpis quotes-kpis-4">
          <article className="rounded-md border border-outline-variant bg-surface p-4">
            <span className="font-caption text-caption">{t('الإضافات', 'Additions')}</span>
            <p className="font-mono text-headline-sm text-success" dir="ltr">{flags.selling ? egpDisplay(row.additions || row.selling_amount, lang) : t('غير مصرح', 'Unauthorized')}</p>
          </article>
          <article className="rounded-md border border-outline-variant bg-surface p-4">
            <span className="font-caption text-caption">{t('الخصومات', 'Deductions')}</span>
            <p className="font-mono text-headline-sm text-danger" dir="ltr">{flags.selling ? egpDisplay(row.deductions || '0', lang) : t('غير مصرح', 'Unauthorized')}</p>
          </article>
          <article className="rounded-md border border-outline-variant bg-surface p-4">
            <span className="font-caption text-caption">{t('صافي التعديل', 'Net change')}</span>
            <p className="font-mono text-headline-sm text-primary" dir="ltr">{flags.selling ? egpDisplay(row.net_change || row.selling_amount, lang) : t('غير مصرح', 'Unauthorized')}</p>
          </article>
        </section>
      ) : null}

      {status === 'draft' && can('contracts.manage') ? (
        <article className="flex flex-col gap-3 rounded-md border border-outline-variant bg-surface p-6">
          <h2 className="font-headline text-headline-sm">{t('محرر بنود الملحق', 'Addendum line editor')}</h2>
          {lines.map((line, index) => (
            <div key={index} className="grid grid-cols-1 gap-2 md:grid-cols-5">
              <SelectField
                label={t('النوع', 'Type')}
                value={line.kind}
                options={[
                  { value: 'add', label: t('إضافة', 'Addition') },
                  { value: 'remove', label: t('تخفيض / حذف', 'Reduction / removal') },
                ]}
                onChange={(e) => { const next = [...lines]; next[index] = { ...line, kind: e.target.value }; setLines(next); onDirty(true); }}
              />
              <TextField label={t('الوصف', 'Description')} value={line.description} onChange={(e) => { const next = [...lines]; next[index] = { ...line, description: e.target.value }; setLines(next); onDirty(true); }} />
              <TextField label={t('الكمية', 'Qty')} value={line.quantity} onChange={(e) => { const next = [...lines]; next[index] = { ...line, quantity: e.target.value }; setLines(next); onDirty(true); }} />
              {flags.sellingUpdate ? <TextField label={t('سعر البيع', 'Selling')} value={line.unitPrice} onChange={(e) => { const next = [...lines]; next[index] = { ...line, unitPrice: e.target.value }; setLines(next); onDirty(true); }} /> : null}
              {flags.costsUpdate ? <TextField label={t('تكلفة داخلية', 'Internal cost')} value={line.costUnitPrice} onChange={(e) => { const next = [...lines]; next[index] = { ...line, costUnitPrice: e.target.value }; setLines(next); onDirty(true); }} /> : null}
            </div>
          ))}
          <p className="font-caption text-caption">{t('تجاوز التكلفة الداخلية لا يُحوَّل تلقائياً إلى دين على العميل.', 'Internal cost overruns do not automatically become customer debt.')}</p>
          <Button variant="outline" type="button" onClick={() => { setLines([...lines, { kind: 'add', description: '', quantity: '1', unitPrice: '0', costUnitPrice: '0', lineSell: '' }]); onDirty(true); }}>{t('بند إضافي', 'Add line')}</Button>
          <Button
            disabled={busy}
            onClick={() =>
              onBusy(async () => {
                await saveAddendumLines(
                  String(row.id),
                  lines.map((line) => ({
                    description: line.description,
                    quantity: line.kind === 'remove' && !String(line.quantity).startsWith('-') ? `-${line.quantity}` : line.quantity,
                    unitPrice: line.unitPrice,
                    costUnitPrice: line.costUnitPrice,
                  }))
                );
                onDirty(false);
              }, t('حُفظت بنود الملحق', 'Addendum lines saved'))
            }
          >
            {t('حفظ البنود', 'Save lines')}
          </Button>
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
                <tr><td colSpan={3} className="px-3 py-4">{t('لا بنود محفوظة', 'No saved lines')}</td></tr>
              ) : existing.map((line, index) => (
                <tr key={index}>
                  <td className="whitespace-normal">{line.description}</td>
                  <td className="font-mono" dir="ltr">{qtyDisplay(line.quantity)}</td>
                  {flags.selling ? <td className="font-mono" dir="ltr">{egpDisplay(line.lineSell || line.unitPrice, lang)}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </article>
      )}

      <article className="rounded-md border border-outline-variant bg-surface p-6">
        <h2 className="font-headline text-headline-sm">{t('سجل الاعتماد', 'Approval history')}</h2>
        <ul className="mt-3 flex flex-col gap-2">
          <li className="font-body text-body-sm">{t('أُنشئ', 'Created')} · {quotesDate(row.created_at, lang)}</li>
          {row.approved_at ? <li className="font-body text-body-sm">{t('اعتُمد', 'Approved')} · {quotesDate(row.approved_at, lang)}</li> : null}
          {row.accepted_at ? <li className="font-body text-body-sm">{t('قَبِل العميل', 'Customer accepted')} · {quotesDate(row.accepted_at, lang)}</li> : null}
        </ul>
        <p className="mt-3 font-caption text-caption text-on-surface-variant">{t('لا مستندات مرفقة بعد.', 'No attached documents yet.')}</p>
      </article>
    </div>
  );
}
