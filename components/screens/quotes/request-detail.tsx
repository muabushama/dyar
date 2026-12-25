'use client';

import { useEffect, useState } from 'react';
import { Button, ComboboxField, StatusBadge, TextAreaField } from '@/components/ui';
import type { Lang } from '@/lib/dyar-types';
import {
  addClarification,
  assignPricingRequest,
  createPricingVersion,
  quotesLookups,
  startPricingRequest,
} from '@/lib/quotes-api';
import { CrmIcon, QuotesWorkflow, STATUS_LABELS, activityLabel, quotesDate, statusLabel, tFor } from './quotes-ui';

export function PricingRequestDetail({
  lang,
  row,
  can,
  busy,
  onBusy,
  onToast,
  onOpenPricing,
}: {
  lang: Lang;
  row: Record<string, unknown>;
  can: (code: string) => boolean;
  busy: boolean;
  onBusy: (fn: () => Promise<unknown>, ok: string, after?: (result: unknown) => void) => void;
  onToast: (msg: string, tone?: 'success' | 'danger') => void;
  onOpenPricing: (versionId: string) => void;
}) {
  const t = tFor(lang);
  const status = String(row.status || '');
  const tone = STATUS_LABELS[status]?.tone || 'neutral';
  const [staff, setStaff] = useState<Array<{ value: string; label: string; hint?: string }>>([]);
  const [assignee, setAssignee] = useState(String(row.assigned_user_id || ''));
  const [question, setQuestion] = useState('');
  const versions = (row.versions as Array<Record<string, string>>) || [];
  const events = (row.events as Array<Record<string, string>>) || [];
  const clarifications = (row.clarifications as Array<Record<string, string>>) || [];
  const drawings = (row.drawings as Array<Record<string, string>>) || [];
  const latest = versions[versions.length - 1];

  useEffect(() => {
    if (!can('pricing.manage')) return;
    void quotesLookups('staff').then((res) => setStaff((res.items as Array<{ value: string; label: string; hint?: string }>) || []));
  }, [can]);

  return (
    <div className="flex flex-col gap-6">
      <QuotesWorkflow
        lang={lang}
        currentId={status === 'completed' ? 'draft' : 'request'}
        nextAction={
          status === 'pending'
            ? t('إسناد موظف مسؤول ثم بدء التسعير', 'Assign a responsible employee then start pricing')
            : latest?.id
              ? t('فتح مساحة التسعير', 'Open the pricing workspace')
              : t('إنشاء مسودة تسعير', 'Create a pricing draft')
        }
      />
      <nav className="flex items-center gap-1 font-caption text-caption text-on-surface-variant">
        <span>{t('عروض الأسعار والعقود', 'Quotations & contracts')}</span>
        <CrmIcon name="chevron_left" className="text-[14px]" />
        <span>{t('طلبات التسعير', 'Pricing requests')}</span>
        <CrmIcon name="chevron_left" className="text-[14px]" />
        <span className="font-mono font-semibold text-on-surface" dir="ltr">{String(row.code)}</span>
      </nav>
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-md border border-outline-variant bg-surface p-6">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-headline-md font-bold text-primary" dir="ltr">{String(row.code)}</span>
            <h1 className="font-headline text-headline-lg">{String(row.customer_name || '')}</h1>
            <StatusBadge tone={tone}>{statusLabel(status, lang)}</StatusBadge>
          </div>
          <p className="font-body text-body-md text-on-surface-variant">
            {t('المشروع', 'Project')}: <span className="font-mono font-semibold text-on-surface" dir="ltr">{String(row.project_code || '')}</span>
            {' · '}
            {t('المقايسة', 'BOQ')}: <span className="font-mono" dir="ltr">{String(row.boq_code || '')}</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {can('pricing.manage') && (status === 'pending' || status === 'assigned' || status === 'in_progress') ? (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                if (!question.trim()) {
                  onToast(t('أدخل سؤال التوضيح', 'Enter a clarification question'), 'danger');
                  return;
                }
                onBusy(() => addClarification(String(row.id), question), t('أُرسل طلب التوضيح', 'Clarification sent'));
              }}
            >
              <CrmIcon name="help_outline" className="text-[18px]" />
              {t('طلب توضيح فني', 'Request clarification')}
            </Button>
          ) : null}
          {can('pricing.manage') && status === 'assigned' ? (
            <Button disabled={busy} onClick={() => onBusy(() => startPricingRequest(String(row.id)), t('بدأ التسعير', 'Pricing started'))}>
              {t('بدء التسعير', 'Start pricing')}
            </Button>
          ) : null}
          {can('pricing.manage') && (status === 'assigned' || status === 'in_progress' || status === 'completed') ? (
            <Button
              disabled={busy}
              onClick={() => {
                if (latest?.id) {
                  onOpenPricing(String(latest.id));
                  return;
                }
                onBusy(async () => {
                  const created = (await createPricingVersion(String(row.id))) as { id: string };
                  onOpenPricing(created.id);
                }, t('تم إنشاء نسخة تسعير', 'Pricing version created'));
              }}
            >
              <CrmIcon name="calculate" className="text-[18px]" />
              {t('بدء / فتح التسعير', 'Start / open pricing')}
            </Button>
          ) : null}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
          <article className="flex flex-col gap-4 rounded-md border border-outline-variant bg-surface p-6">
            <header className="flex items-center justify-between border-b border-outline-variant pb-2">
              <div className="flex items-center gap-2">
                <CrmIcon name="verified" className="text-[20px] text-success" />
                <h2 className="font-headline text-headline-sm">{t('بيانات المقايسة المعتمدة فنياً (للقراءة فقط)', 'Approved BOQ (read-only)')}</h2>
              </div>
              <span className="rounded bg-surface-muted px-2 py-1 font-mono text-caption" dir="ltr">{String(row.boq_code)}</span>
            </header>
            <p className="rounded border border-outline-variant bg-surface-subtle p-3 font-caption text-caption text-on-surface-variant">
              <CrmIcon name="lock" className="text-[16px]" />{' '}
              {t('تظل المقايسة المعتمدة فنياً ثابتة دون تعديل؛ أي تغيير في الكميات يتطلب طلب توضيح فني.', 'The approved BOQ stays immutable. Quantity changes require a technical clarification.')}
            </p>
            <dl className="quotes-dl">
              <div><dt>{t('المقايسة', 'BOQ')}</dt><dd className="font-mono" dir="ltr">{String(row.boq_code || '—')}</dd></div>
              <div><dt>{t('المراجعة', 'Revision')}</dt><dd className="font-mono" dir="ltr">{String(row.boq_revision || '—')}</dd></div>
              <div><dt>{t('العميل', 'Customer')}</dt><dd>{String(row.customer_name || '—')}</dd></div>
              <div><dt>{t('المشروع', 'Project')}</dt><dd className="font-mono" dir="ltr">{String(row.project_code || '—')}</dd></div>
              <div><dt>{t('الوحدة', 'Unit')}</dt><dd>{String(row.unit_name || '—')}</dd></div>
              <div><dt>{t('الاعتماد الفني', 'Technical approval')}</dt><dd className="font-mono" dir="ltr">{quotesDate(row.technical_approval_at, lang)}</dd></div>
              <div><dt>{t('المسؤول', 'Assignee')}</dt><dd>{String(row.assignee || '—')}</dd></div>
              <div><dt>{t('الاستحقاق', 'Due')}</dt><dd className="font-mono" dir="ltr">{quotesDate(row.due_on, lang)}</dd></div>
            </dl>
            <p className="font-body text-body-sm">{String(row.notes || t('لا توجد ملاحظات', 'No notes'))}</p>
          </article>
          <article className="flex flex-col gap-3 rounded-md border border-outline-variant bg-surface p-6">
            <h2 className="font-headline text-headline-sm">{t('الرسومات والمرفقات المرتبطة', 'Linked drawings')}</h2>
            {drawings.length === 0 ? (
              <p className="font-body text-body-sm text-on-surface-variant">{t('لا توجد رسومات مرتبطة', 'No linked drawings')}</p>
            ) : (
              drawings.map((item) => (
                <div key={String(item.id)} className="flex items-center justify-between rounded border border-outline-variant bg-surface-subtle p-3">
                  <span>{String(item.title)}</span>
                  <StatusBadge>{statusLabel(item.status, lang)}</StatusBadge>
                </div>
              ))
            )}
          </article>
          {can('pricing.manage') && (status === 'pending' || status === 'assigned') ? (
            <article className="flex flex-col gap-3 rounded-md border border-outline-variant bg-surface p-6">
              <h2 className="font-headline text-headline-sm">{t('إسناد طلب تسعير', 'Assign pricing request')}</h2>
              <ComboboxField
                label={t('المسعّر', 'Pricer')}
                value={assignee}
                onChange={setAssignee}
                options={staff}
                searchPlaceholder={t('بحث عن موظف', 'Search staff')}
                onSearch={(q) => void quotesLookups('staff', q).then((res) => setStaff((res.items as Array<{ value: string; label: string }>) || []))}
              />
              <Button
                disabled={busy || !assignee}
                onClick={() => onBusy(() => assignPricingRequest(String(row.id), assignee), t('تم الإسناد', 'Assigned'))}
              >
                {t('إسناد', 'Assign')}
              </Button>
            </article>
          ) : null}
          {can('pricing.manage') ? (
            <article className="flex flex-col gap-3 rounded-md border border-outline-variant bg-surface p-6">
              <h2 className="font-headline text-headline-sm">{t('طلب توضيح فني', 'Technical clarification')}</h2>
              <TextAreaField label={t('السؤال', 'Question')} value={question} onChange={(e) => setQuestion(e.target.value)} />
            </article>
          ) : null}
        </div>
        <div className="flex flex-col gap-6">
          <article className="rounded-md border border-outline-variant bg-surface p-6">
            <h2 className="mb-3 font-headline text-headline-sm">{t('النشاط', 'Activity')}</h2>
            {events.map((event) => (
              <div key={String(event.id || event.created_at)} className="mb-3 border-s-2 border-primary ps-3">
                <div className="font-label text-label-sm">{activityLabel(event.event_type, lang)}</div>
                <div className="font-caption text-caption text-on-surface-variant">{quotesDate(event.created_at, lang)}</div>
              </div>
            ))}
          </article>
          <article className="rounded-md border border-outline-variant bg-surface p-6">
            <h2 className="mb-3 font-headline text-headline-sm">{t('التوضيحات', 'Clarifications')}</h2>
            {clarifications.length === 0 ? <p className="font-caption text-caption">{t('لا يوجد', 'None')}</p> : null}
            {clarifications.map((item) => (
              <p key={String(item.id)} className="font-body text-body-sm">{String(item.question)}</p>
            ))}
          </article>
        </div>
      </div>
    </div>
  );
}
