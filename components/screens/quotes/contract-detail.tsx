'use client';

import { useState } from 'react';
import { Button, StatusBadge, TextAreaField, TextField } from '@/components/ui';
import type { Lang } from '@/lib/dyar-types';
import { approveContract, confirmContract, patchContract, savePaymentStages, submitContract } from '@/lib/quotes-api';
import { QuotesWorkflow, STATUS_LABELS, egpDisplay, quotesDate, statusLabel, tFor } from './quotes-ui';

type StageDraft = { name: string; amount: string; percent: string; dueOn: string; conditions: string; notes: string };

function auditActionLabel(action: string, lang: Lang) {
  const key = String(action || '');
  const map: Record<string, { ar: string; en: string }> = {
    'contracts.created': { ar: 'إنشاء العقد', en: 'Contract created' },
    'contracts.pending_approval': { ar: 'إرسال للاعتماد', en: 'Submitted for approval' },
    'contracts.approved': { ar: 'اعتماد العقد', en: 'Contract approved' },
    'contracts.confirmed': { ar: 'تأكيد التعاقد والتسليم', en: 'Contract confirmed and handed off' },
    'contracts.confirm': { ar: 'تأكيد التعاقد والتسليم', en: 'Contract confirmed and handed off' },
  };
  const hit = map[key];
  if (hit) return lang === 'ar' ? hit.ar : hit.en;
  return key || (lang === 'ar' ? 'حدث' : 'Event');
}

export function ContractDetail({
  lang,
  row,
  can,
  busy,
  onBusy,
  onDirty,
  onOpenAddendum,
}: {
  lang: Lang;
  row: Record<string, unknown>;
  can: (code: string) => boolean;
  busy: boolean;
  onBusy: (fn: () => Promise<unknown>, ok: string, after?: (result: unknown) => void) => void;
  onDirty: (dirty: boolean) => void;
  onOpenAddendum?: (id: string) => void;
}) {
  const t = tFor(lang);
  const status = String(row.status || '');
  const confirmed = ['confirmed', 'signed'].includes(status);
  const locked = ['approved', 'confirmed', 'signed'].includes(status);
  const editable = can('contracts.manage') && !locked;
  const stages = ((row.paymentStages as Array<Record<string, string>>) || []).map((stage) => ({
    name: String(stage.name || ''),
    amount: String(stage.amount || ''),
    percent: String(stage.percent || ''),
    dueOn: String(stage.due_on || '').slice(0, 10),
    conditions: String(stage.conditions || ''),
    notes: String(stage.notes || ''),
  }));
  const [draft, setDraft] = useState<StageDraft[]>(stages.length ? stages : [{ name: '', amount: '', percent: '', dueOn: '', conditions: '', notes: '' }]);
  const [scope, setScope] = useState(String(row.scope_text || ''));
  const [terms, setTerms] = useState(String(row.terms_text || ''));
  const [exclusions, setExclusions] = useState(String(row.exclusions_text || ''));
  const [startOn, setStartOn] = useState(String(row.start_on || '').slice(0, 10));
  const [delivery, setDelivery] = useState(String(row.expected_delivery_on || '').slice(0, 10));
  const [section, setSection] = useState<'overview' | 'payments' | 'addenda' | 'docs' | 'audit'>('overview');
  const flags = (row.financial || {}) as Record<string, boolean>;
  const addenda = (row.addenda as Array<Record<string, string>>) || [];
  const milestones = (row.milestones as Array<Record<string, string>>) || [];
  const stagesList = ((row.paymentStages as Array<Record<string, string>>) || []);

  return (
    <div className="flex flex-col gap-6">
      <QuotesWorkflow
        lang={lang}
        currentId={confirmed ? 'planning' : status === 'approved' ? 'contract_ok' : 'contract_prep'}
        nextAction={
          status === 'draft'
            ? t('استكمال النطاق وجدول الدفعات ثم الإرسال للاعتماد', 'Complete scope and payment stages then submit')
            : status === 'pending_approval'
              ? t('اعتماد العقد', 'Approve the contract')
              : status === 'approved'
                ? t('تأكيد العقد والتسليم التجاري للتخطيط', 'Confirm the contract and commercially hand off for planning')
                : t('إنشاء ملحق عند طلب تغيير العميل — دون تعديل العقد الأصلي', 'Create an addendum for customer changes — do not edit the original contract')
        }
        blockedReason={locked ? t('العقد المعتمد أو المؤكد للقراءة فقط.', 'Approved or confirmed contracts are read-only.') : undefined}
      />
      <section className="flex flex-wrap items-start justify-between gap-4 rounded-md border border-outline-variant bg-surface p-6">
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-headline text-headline-lg">
              {confirmed ? t('عقد تنفيذ أعمال تشطيب:', 'Finishing works contract:') : t('تجهيز عقد تنفيذ:', 'Contract preparation:')}{' '}
              <span className="font-mono font-bold text-primary" dir="ltr">{String(row.code)}</span>
            </h1>
            <StatusBadge tone={STATUS_LABELS[status]?.tone || 'neutral'}>{statusLabel(status, lang)}</StatusBadge>
          </div>
          <p className="font-body text-body-md text-on-surface-variant">
            {t('العميل:', 'Customer:')} <strong className="text-on-surface">{String(row.customer_name || '—')}</strong>
            {' · '}{t('المشروع:', 'Project:')} <span className="font-mono" dir="ltr">{String(row.project_code || '—')}</span>
          </p>
          <p className="font-caption text-caption text-on-surface-variant">
            {t('البدء:', 'Start:')} <span className="font-mono text-on-surface" dir="ltr">{quotesDate(startOn, lang)}</span>
            {' · '}{t('التسليم:', 'Delivery:')} <span className="font-mono text-on-surface" dir="ltr">{quotesDate(delivery, lang)}</span>
            {' · '}{t('العرض المرجعي:', 'Quote ref:')} <span className="font-mono text-primary" dir="ltr">{String(row.quote_code || '—')}</span>
            {' · '}{t('الوحدة:', 'Unit:')} {String(row.unit_name || '—')}
            {' · '}{t('المقايسة:', 'BOQ:')} <span className="font-mono" dir="ltr">{String(row.boq_code || '—')}</span>
          </p>
        </div>
        {flags.selling ? (
          <div className="flex items-end gap-8">
            <div className="flex flex-col items-end">
              <span className="font-caption text-caption text-on-surface-variant">{t('القيمة الأساسية', 'Base amount')}</span>
              <span className="font-mono text-headline-sm font-semibold" dir="ltr">{egpDisplay(row.contractual_amount, lang)}</span>
            </div>
            <div className="flex flex-col items-end">
              <span className="font-caption text-caption text-on-surface-variant">{t('القيمة المعدلة (بعد الملاحق)', 'Revised after addenda')}</span>
              <span className="font-mono text-headline-lg font-bold text-primary" dir="ltr">{egpDisplay(row.revised_contractual_amount || row.contractual_amount, lang)}</span>
            </div>
          </div>
        ) : (
          <p className="font-caption text-caption">{t('المبالغ مخفية — غير مصرح', 'Amounts hidden — unauthorized')}</p>
        )}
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
          <h2 className="font-headline text-headline-sm text-on-success-container">{t('تم اعتماد العقد وتفعيل المشروع التنفيذي بنجاح', 'Contract approved and execution project activated')}</h2>
          <p className="mt-1 font-body text-body-sm">{t('التسليم التجاري مكتمل. بدء التنفيذ الميداني يتبع تفويض مكتب المشاريع وليس هذه الشاشة.', 'Commercial handoff is complete. Site execution starts only after project-office authorization — not this screen.')}</p>
        </section>
      ) : null}

      <nav className="flex items-center gap-6 overflow-x-auto rounded-md border border-outline-variant bg-surface-subtle px-6" aria-label={t('أقسام تفاصيل العقد', 'Contract detail sections')}>
        {([
          ['overview', t('نظرة عامة والشروط', 'Overview and terms')],
          ['payments', `${t('مراحل الدفعات', 'Payment stages')} (${stagesList.length})`],
          ['addenda', `${t('الملاحق', 'Addenda')} (${addenda.length})`],
          ['docs', t('المستندات الموقعة', 'Signed documents')],
          ['audit', t('سجل التدقيق والتسليم', 'Audit and handoff')],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={section === id ? 'border-b-2 border-primary py-3 font-label text-label-sm font-semibold text-primary' : 'border-b-2 border-transparent py-3 font-label text-label-sm text-on-surface-variant'}
            onClick={() => setSection(id)}
          >
            {label}
          </button>
        ))}
      </nav>

      {section === 'overview' && editable ? (
        <article className="flex flex-col gap-3 rounded-md border border-outline-variant bg-surface p-6">
          <h2 className="font-headline text-headline-sm">{t('الجدول الزمني للتعاقد', 'Contract timeline')}</h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <TextField type="date" label={t('تاريخ البدء', 'Start')} value={startOn} onChange={(e) => { setStartOn(e.target.value); onDirty(true); }} />
            <TextField type="date" label={t('التسليم المتوقع', 'Expected delivery')} value={delivery} onChange={(e) => { setDelivery(e.target.value); onDirty(true); }} />
          </div>
          <TextAreaField label={t('نطاق الأعمال', 'Scope of work')} value={scope} onChange={(e) => { setScope(e.target.value); onDirty(true); }} />
          <TextAreaField label={t('مسؤوليات الطرفين والشروط', 'Responsibilities and terms')} value={terms} onChange={(e) => { setTerms(e.target.value); onDirty(true); }} />
          <TextAreaField label={t('الاستثناءات', 'Exclusions')} value={exclusions} onChange={(e) => { setExclusions(e.target.value); onDirty(true); }} />
          <Button disabled={busy} onClick={() => onBusy(async () => { await patchContract(String(row.id), { startOn, expectedDeliveryOn: delivery, scopeText: scope, termsText: terms, exclusionsText: exclusions }); onDirty(false); }, t('تم الحفظ', 'Saved'))}>{t('حفظ العقد', 'Save contract')}</Button>
        </article>
      ) : section === 'overview' ? (
        <article className="grid grid-cols-1 gap-3 rounded-md border border-outline-variant bg-surface p-6 md:grid-cols-2">
          <h2 className="font-headline text-headline-sm md:col-span-2">{t('بيانات العقد', 'Contract information')}</h2>
          <div className="quotes-readonly"><span>{t('تاريخ البدء', 'Start')}</span><p className="font-mono" dir="ltr">{quotesDate(startOn, lang)}</p></div>
          <div className="quotes-readonly"><span>{t('التسليم المتوقع', 'Expected delivery')}</span><p className="font-mono" dir="ltr">{quotesDate(delivery, lang)}</p></div>
          <div className="quotes-readonly md:col-span-2"><span>{t('نطاق الأعمال', 'Scope of work')}</span><p className="whitespace-pre-wrap font-body text-body-sm">{scope || '—'}</p></div>
          <div className="quotes-readonly md:col-span-2"><span>{t('مسؤوليات الطرفين والشروط', 'Responsibilities and terms')}</span><p className="whitespace-pre-wrap font-body text-body-sm">{terms || '—'}</p></div>
          <div className="quotes-readonly md:col-span-2"><span>{t('الاستثناءات', 'Exclusions')}</span><p className="whitespace-pre-wrap font-body text-body-sm">{exclusions || '—'}</p></div>
        </article>
      ) : null}

      {section === 'payments' ? (
      <article className="flex flex-col gap-3 rounded-md border border-outline-variant bg-surface p-6">
        <h2 className="font-headline text-headline-sm">{t('مراحل الدفعات التعاقدية', 'Contractual payment stages')}</h2>
        {editable ? (
          <>
            {draft.map((stage, index) => (
              <div key={index} className="grid grid-cols-1 gap-2 md:grid-cols-3">
                <TextField label={t('اسم المرحلة', 'Stage name')} value={stage.name} onChange={(e) => { const next = [...draft]; next[index] = { ...stage, name: e.target.value }; setDraft(next); onDirty(true); }} />
                <TextField label={t('المبلغ', 'Amount')} value={stage.amount} onChange={(e) => { const next = [...draft]; next[index] = { ...stage, amount: e.target.value }; setDraft(next); onDirty(true); }} />
                <TextField label={t('النسبة %', 'Percent %')} value={stage.percent} onChange={(e) => { const next = [...draft]; next[index] = { ...stage, percent: e.target.value }; setDraft(next); onDirty(true); }} />
                <TextField type="date" label={t('الاستحقاق / المعلم', 'Due / milestone')} value={stage.dueOn} onChange={(e) => { const next = [...draft]; next[index] = { ...stage, dueOn: e.target.value }; setDraft(next); onDirty(true); }} />
                <TextField label={t('شروط الدفع', 'Payment conditions')} value={stage.conditions} onChange={(e) => { const next = [...draft]; next[index] = { ...stage, conditions: e.target.value }; setDraft(next); onDirty(true); }} />
                <TextField label={t('ملاحظات', 'Notes')} value={stage.notes} onChange={(e) => { const next = [...draft]; next[index] = { ...stage, notes: e.target.value }; setDraft(next); onDirty(true); }} />
              </div>
            ))}
            <Button variant="outline" type="button" onClick={() => { setDraft([...draft, { name: '', amount: '', percent: '', dueOn: '', conditions: '', notes: '' }]); onDirty(true); }}>{t('مرحلة إضافية', 'Add stage')}</Button>
            <Button disabled={busy} onClick={() => onBusy(async () => { await savePaymentStages(String(row.id), draft.filter((stage) => stage.name.trim() || stage.amount.trim() || stage.percent.trim())); onDirty(false); }, t('حُفظ جدول الدفعات', 'Payment schedule saved'))}>{t('حفظ الجدول', 'Save schedule')}</Button>
          </>
        ) : (
          <table className="quotes-sheet">
            <thead>
              <tr>
                <th>{t('المرحلة', 'Stage')}</th>
                <th>{t('المبلغ', 'Amount')}</th>
                <th>{t('الاستحقاق', 'Due')}</th>
                <th>{t('جاهزية التحصيل', 'Collection readiness')}</th>
              </tr>
            </thead>
            <tbody>
              {((row.paymentStages as Array<Record<string, string>>) || []).map((stage) => (
                <tr key={String(stage.id || stage.name)}>
                  <td>{stage.name}</td>
                  <td className="font-mono" dir="ltr">{flags.selling ? egpDisplay(stage.amount, lang) : t('غير مصرح', 'Unauthorized')}</td>
                  <td className="font-mono" dir="ltr">{quotesDate(stage.due_on, lang)}</td>
                  <td>
                    <span className="quotes-unverified">
                      {stage.payment_status === 'unavailable' ? t('غير متاح', 'unavailable') : stage.payment_status === 'recorded' ? t('مسجّل', 'recorded') : t('غير موثّق — بانتظار تخصيص محاسبي', 'unverified — awaiting accounting allocation')}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </article>
      ) : null}

      {section === 'addenda' ? (
      <div className="grid grid-cols-1 gap-4">
        <article className="rounded-md border border-outline-variant bg-surface p-6">
          <h2 className="font-headline text-headline-sm">{t('ملخص الملاحق', 'Addenda summary')}</h2>
          {addenda.length === 0 ? <p className="mt-2 font-body text-body-sm text-on-surface-variant">{t('لا ملاحق', 'No addenda')}</p> : (
            <ul className="mt-2 flex flex-col gap-2">
              {addenda.map((item) => (
                <li key={String(item.id)} className="flex justify-between gap-2 border-b border-outline-variant py-2">
                  <button type="button" className="text-start text-primary" onClick={() => onOpenAddendum?.(String(item.id))}>
                    {t('ملحق', 'Addendum')} {item.addendum_no} · {statusLabel(item.status, lang)}
                  </button>
                  <span className="font-mono" dir="ltr">{flags.selling ? egpDisplay(item.selling_amount, lang) : '—'}</span>
                </li>
              ))}
            </ul>
          )}
        </article>
      </div>
      ) : null}

      {section === 'docs' ? (
      <article className="rounded-md border border-outline-variant bg-surface p-6">
        <h2 className="font-headline text-headline-sm">{t('المعالم والمستندات', 'Milestones and documents')}</h2>
        {milestones.length === 0 ? <p className="mt-2 font-body text-body-sm text-on-surface-variant">{t('لا معالم مسجّلة', 'No milestones recorded')}</p> : (
          <ul className="mt-2 flex flex-col gap-2">
            {milestones.map((item) => (
              <li key={String(item.id)} className="font-body text-body-sm">{String(item.name || item.title || '—')} · {quotesDate(item.due_on || item.created_at, lang)}</li>
            ))}
          </ul>
        )}
        <p className="mt-3 font-caption text-caption text-on-surface-variant">{t('لا مستندات موقّعة مرفوعة بعد (تخزين الملفات الحالي).', 'No signed documents uploaded yet (current file storage).')}</p>
      </article>
      ) : null}

      {section === 'audit' ? (
      <article className="rounded-md border border-outline-variant bg-surface p-6">
        <h2 className="font-headline text-headline-sm">{t('سجل التدقيق والتسليم', 'Audit and handoff')}</h2>
        {((row.auditEvents as Array<Record<string, string>>) || []).length === 0 ? (
          <p className="mt-2 font-body text-body-sm text-on-surface-variant">{t('لا أحداث تدقيق مسجّلة لهذا العقد.', 'No audit events are recorded for this contract.')}</p>
        ) : (
          <ul className="mt-2 flex flex-col gap-2">
            {((row.auditEvents as Array<Record<string, string>>) || []).map((item, index) => (
              <li key={`${item.action}-${item.occurred_at}-${index}`} className="flex flex-wrap justify-between gap-2 border-b border-outline-variant py-2 font-body text-body-sm">
                <span>{auditActionLabel(item.action, lang)}</span>
                <span className="font-mono text-on-surface-variant" dir="ltr">{quotesDate(item.occurred_at, lang)}{item.actor ? ` · ${item.actor}` : ''}</span>
              </li>
            ))}
          </ul>
        )}
      </article>
      ) : null}
    </div>
  );
}
