'use client';

import { useState } from 'react';
import { Button, StatusBadge, TextAreaField, TextField } from '@/components/ui';
import type { Lang } from '@/lib/dyar-types';
import { approveContract, confirmContract, patchContract, savePaymentStages, submitContract } from '@/lib/quotes-api';
import { STATUS_LABELS, statusLabel, tFor } from './quotes-ui';

type StageDraft = { name: string; amount: string; dueOn: string; conditions: string };

export function ContractDetail({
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
  const locked = ['approved', 'confirmed', 'signed'].includes(status);
  const editable = can('contracts.manage') && !locked;
  const stages = ((row.paymentStages as Array<Record<string, string>>) || []).map((stage) => ({
    name: String(stage.name || ''),
    amount: String(stage.amount || ''),
    dueOn: String(stage.due_on || ''),
    conditions: String(stage.conditions || ''),
  }));
  const [draft, setDraft] = useState<StageDraft[]>(stages.length ? stages : [{ name: '', amount: '', dueOn: '', conditions: '' }]);
  const [scope, setScope] = useState(String(row.scope_text || ''));
  const [terms, setTerms] = useState(String(row.terms_text || ''));
  const [startOn, setStartOn] = useState(String(row.start_on || ''));
  const [delivery, setDelivery] = useState(String(row.expected_delivery_on || ''));
  const flags = (row.financial || {}) as Record<string, boolean>;

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-md border border-outline-variant bg-surface p-6">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-headline-md font-bold text-primary" dir="ltr">{String(row.code)}</span>
            <StatusBadge tone={STATUS_LABELS[status]?.tone || 'neutral'}>{statusLabel(status, lang)}</StatusBadge>
          </div>
          <p className="font-body text-body-md">{String(row.customer_name || '')} · {String(row.quote_code || '')}</p>
          {flags.selling ? (
            <section className="quotes-kpis quotes-kpis-4 mt-3 max-w-xl">
              <article className="rounded-md border border-outline-variant p-3">
                <span className="font-caption text-caption text-on-surface-subtle">{t('القيمة الأصلية', 'Original amount')}</span>
                <p className="font-mono text-headline-sm font-bold" dir="ltr">{String(row.contractual_amount || '')}</p>
              </article>
              <article className="rounded-md border border-outline-variant p-3">
                <span className="font-caption text-caption text-on-surface-subtle">{t('القيمة الحالية', 'Current amount')}</span>
                <p className="font-mono text-headline-sm font-bold text-primary" dir="ltr">{String(row.revised_contractual_amount || row.contractual_amount || '')}</p>
              </article>
            </section>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {can('contracts.manage') && status === 'draft' ? (
            <Button disabled={busy} onClick={() => onBusy(() => submitContract(String(row.id)), t('أُرسل للاعتماد', 'Submitted'))}>{t('إرسال للاعتماد', 'Submit')}</Button>
          ) : null}
          {can('contracts.approve') && status === 'pending_approval' ? (
            <Button disabled={busy} onClick={() => onBusy(() => approveContract(String(row.id)), t('تم الاعتماد', 'Approved'))}>{t('اعتماد', 'Approve')}</Button>
          ) : null}
          {can('contracts.approve') && (status === 'approved' || status === 'signed') ? (
            <Button disabled={busy} onClick={() => onBusy(() => confirmContract(String(row.id)), t('تم تأكيد العقد', 'Contract confirmed'))}>{t('تأكيد وتسليم للتنفيذ', 'Confirm and hand off')}</Button>
          ) : null}
        </div>
      </section>
      {status === 'confirmed' ? (
        <section className="rounded-md border border-success bg-success-container p-6">
          <h2 className="font-headline text-headline-sm text-on-success-container">{t('تم تسليم المشروع للتنفيذ', 'Project handed off to execution')}</h2>
          <p className="font-body text-body-sm">{t('التحويل التجاري مكتمل. لا يُعاد إنشاء حدث تحويل.', 'Commercial conversion is complete. Historical conversion is reused.')}</p>
        </section>
      ) : null}
      <article className="flex flex-col gap-3 rounded-md border border-outline-variant bg-surface p-6">
        <h2 className="font-headline text-headline-sm">{t('تجهيز العقد', 'Contract preparation')}</h2>
        <TextField label={t('تاريخ البدء', 'Start')} value={startOn} disabled={!editable} onChange={(e) => { setStartOn(e.target.value); onDirty(true); }} />
        <TextField label={t('التسليم المتوقع', 'Expected delivery')} value={delivery} disabled={!editable} onChange={(e) => { setDelivery(e.target.value); onDirty(true); }} />
        <TextAreaField label={t('النطاق', 'Scope')} value={scope} disabled={!editable} onChange={(e) => { setScope(e.target.value); onDirty(true); }} />
        <TextAreaField label={t('الشروط', 'Terms')} value={terms} disabled={!editable} onChange={(e) => { setTerms(e.target.value); onDirty(true); }} />
        {editable ? (
          <Button disabled={busy} onClick={() => onBusy(async () => { await patchContract(String(row.id), { startOn, expectedDeliveryOn: delivery, scopeText: scope, termsText: terms }); onDirty(false); }, t('تم الحفظ', 'Saved'))}>{t('حفظ العقد', 'Save contract')}</Button>
        ) : null}
      </article>
      <article className="flex flex-col gap-3 rounded-md border border-outline-variant bg-surface p-6">
        <h2 className="font-headline text-headline-sm">{t('بناء جدول الدفعات', 'Payment schedule builder')}</h2>
        {draft.map((stage, index) => (
          <div key={index} className="grid grid-cols-1 gap-2 md:grid-cols-4">
            <TextField label={t('المرحلة', 'Stage')} value={stage.name} disabled={locked || !can('contracts.manage')} onChange={(e) => { const next = [...draft]; next[index] = { ...stage, name: e.target.value }; setDraft(next); onDirty(true); }} />
            <TextField label={t('المبلغ', 'Amount')} value={stage.amount} disabled={locked || !can('contracts.manage')} onChange={(e) => { const next = [...draft]; next[index] = { ...stage, amount: e.target.value }; setDraft(next); onDirty(true); }} />
            <TextField label={t('الاستحقاق', 'Due')} value={stage.dueOn} disabled={locked || !can('contracts.manage')} onChange={(e) => { const next = [...draft]; next[index] = { ...stage, dueOn: e.target.value }; setDraft(next); onDirty(true); }} />
            <TextField label={t('الشروط', 'Conditions')} value={stage.conditions} disabled={locked || !can('contracts.manage')} onChange={(e) => { const next = [...draft]; next[index] = { ...stage, conditions: e.target.value }; setDraft(next); onDirty(true); }} />
          </div>
        ))}
        {!locked && can('contracts.manage') ? (
          <>
            <Button variant="outline" type="button" onClick={() => { setDraft([...draft, { name: '', amount: '', dueOn: '', conditions: '' }]); onDirty(true); }}>{t('مرحلة إضافية', 'Add stage')}</Button>
            <Button disabled={busy} onClick={() => onBusy(async () => { await savePaymentStages(String(row.id), draft); onDirty(false); }, t('حُفظ جدول الدفعات', 'Payment schedule saved'))}>{t('حفظ الجدول', 'Save schedule')}</Button>
          </>
        ) : (
          <p className="font-caption text-caption">{t('جدول الدفعات غير قابل للتعديل بعد الاعتماد', 'Payment schedule is immutable after approval')}</p>
        )}
        <div className="flex flex-col gap-2">
          {((row.paymentStages as Array<Record<string, string>>) || []).map((stage) => (
            <div key={String(stage.id)} className="rounded border border-outline-variant p-2 font-caption text-caption">
              {stage.name}{' '}
              <span className="quotes-unverified">
                {stage.payment_status === 'unavailable' ? t('غير متاح', 'unavailable') : stage.payment_status === 'recorded' ? t('مسجّل', 'recorded') : t('غير موثّق', 'unverified')}
              </span>
            </div>
          ))}
        </div>
      </article>
    </div>
  );
}
