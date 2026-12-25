'use client';

import { useState } from 'react';
import { Button, StatusBadge, TextField } from '@/components/ui';
import type { Lang } from '@/lib/dyar-types';
import { acceptAddendum, approveAddendum, saveAddendumLines } from '@/lib/quotes-api';
import { STATUS_LABELS, statusLabel, tFor } from './quotes-ui';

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
  onBusy: (fn: () => Promise<unknown>, ok: string) => void;
  onDirty: (dirty: boolean) => void;
}) {
  const t = tFor(lang);
  const status = String(row.status || '');
  const flags = (row.financial || {}) as Record<string, boolean>;
  const existing = ((row.lines as Array<Record<string, string>>) || []).map((line) => ({
    description: String(line.description || ''),
    quantity: String(line.quantity || ''),
    unitPrice: String(line.unit_price || ''),
    costUnitPrice: String(line.cost_unit_price || ''),
  }));
  const [lines, setLines] = useState(existing.length ? existing : [{ description: '', quantity: '1', unitPrice: '0', costUnitPrice: '0' }]);

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-md border border-outline-variant bg-surface p-6">
        <div>
          <h1 className="font-headline text-headline-lg">{t('ملحق', 'Addendum')} {String(row.addendum_no || '')}</h1>
          <StatusBadge tone={STATUS_LABELS[status]?.tone || 'neutral'}>{statusLabel(status, lang)}</StatusBadge>
          <p className="font-body text-body-sm">{String(row.reason || '')}</p>
          <p className="font-caption text-caption">{t('لا تدخل القيمة في الإجمالي التعاقدي إلا بعد قبول العميل واعتماد الصلاحية.', 'Contractual totals change only after customer acceptance and authorization.')}</p>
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
      {status === 'draft' && can('contracts.manage') ? (
        <article className="flex flex-col gap-3 rounded-md border border-outline-variant bg-surface p-6">
          {lines.map((line, index) => (
            <div key={index} className="grid grid-cols-1 gap-2 md:grid-cols-4">
              <TextField label={t('الوصف', 'Description')} value={line.description} onChange={(e) => { const next = [...lines]; next[index] = { ...line, description: e.target.value }; setLines(next); onDirty(true); }} />
              <TextField label={t('الكمية', 'Qty')} value={line.quantity} onChange={(e) => { const next = [...lines]; next[index] = { ...line, quantity: e.target.value }; setLines(next); onDirty(true); }} />
              {flags.sellingUpdate ? <TextField label={t('سعر البيع', 'Selling')} value={line.unitPrice} onChange={(e) => { const next = [...lines]; next[index] = { ...line, unitPrice: e.target.value }; setLines(next); onDirty(true); }} /> : null}
              {flags.costsUpdate ? <TextField label={t('التكلفة', 'Cost')} value={line.costUnitPrice} onChange={(e) => { const next = [...lines]; next[index] = { ...line, costUnitPrice: e.target.value }; setLines(next); onDirty(true); }} /> : null}
            </div>
          ))}
          <Button variant="outline" type="button" onClick={() => { setLines([...lines, { description: '', quantity: '1', unitPrice: '0', costUnitPrice: '0' }]); onDirty(true); }}>{t('بند إضافي', 'Add line')}</Button>
          <Button disabled={busy} onClick={() => onBusy(async () => { await saveAddendumLines(String(row.id), lines); onDirty(false); }, t('حُفظت بنود الملحق', 'Addendum lines saved'))}>{t('حفظ البنود', 'Save lines')}</Button>
        </article>
      ) : null}
    </div>
  );
}
