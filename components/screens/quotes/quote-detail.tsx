'use client';

import { useState } from 'react';
import { Button, StatusBadge, TextAreaField, TextField } from '@/components/ui';
import type { Lang } from '@/lib/dyar-types';
import {
  approveQuotation,
  createContract,
  patchQuotation,
  quotationPdfHref,
  recordQuoteDecision,
  sendQuotation,
  submitQuotation,
} from '@/lib/quotes-api';
import { STATUS_LABELS, statusLabel, tFor } from './quotes-ui';

export function QuotationDetail({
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
  const editable = can('quotations.manage') && ['draft', 'pending_approval', 'negotiation'].includes(status);
  const [scope, setScope] = useState(String(row.scope_text || ''));
  const [exclusions, setExclusions] = useState(String(row.exclusions_text || ''));
  const [terms, setTerms] = useState(String(row.terms_text || ''));
  const [validUntil, setValidUntil] = useState(String(row.valid_until || ''));
  const [summary, setSummary] = useState('');
  const lines = (row.lines as Array<Record<string, string>>) || [];
  const flags = (row.financial || {}) as Record<string, boolean>;

  const mark = () => onDirty(true);

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-md border border-outline-variant bg-surface p-6">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-headline-md font-bold text-primary" dir="ltr">{String(row.quote_code)}</span>
            <StatusBadge tone={STATUS_LABELS[status]?.tone || 'neutral'}>{statusLabel(status, lang)}</StatusBadge>
            {['accepted', 'superseded', 'rejected'].includes(status) ? <span className="quotes-lock">{t('مغلق', 'Locked')}</span> : null}
          </div>
          <p className="font-body text-body-md">{String(row.customer_name || '')} · {String(row.project_code || '')}</p>
          {flags.selling ? <p className="font-mono text-label-md" dir="ltr">{String(row.selling_total || '')}</p> : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {can('quotations.manage') && status === 'draft' ? (
            <Button disabled={busy} onClick={() => onBusy(() => submitQuotation(String(row.id)), t('أُرسل للاعتماد', 'Submitted'))}>
              {t('إرسال للاعتماد', 'Submit for approval')}
            </Button>
          ) : null}
          {can('quotations.approve') && status === 'pending_approval' ? (
            <Button disabled={busy} onClick={() => onBusy(() => approveQuotation(String(row.id)), t('تم الاعتماد', 'Approved'))}>
              {t('اعتماد', 'Approve')}
            </Button>
          ) : null}
          {can('quotations.send') && status === 'approved' ? (
            <Button disabled={busy} onClick={() => onBusy(() => sendQuotation(String(row.id)), t('تم الإرسال', 'Sent'))}>
              {t('إرسال للعميل', 'Send to customer')}
            </Button>
          ) : null}
          {can('quotations.manage') && (status === 'sent' || status === 'negotiation') ? (
            <>
              <Button disabled={busy || !summary} onClick={() => onBusy(() => recordQuoteDecision(String(row.id), { decision: 'accepted', summary }), t('سُجّل القبول', 'Acceptance recorded'))}>
                {t('تسجيل قبول', 'Record acceptance')}
              </Button>
              <Button variant="outline" disabled={busy || !summary} onClick={() => onBusy(() => recordQuoteDecision(String(row.id), { decision: 'negotiation', summary }), t('سُجّل التفاوض', 'Negotiation recorded'))}>
                {t('تسجيل تفاوض', 'Record negotiation')}
              </Button>
              <Button variant="outline" disabled={busy || !summary} onClick={() => onBusy(() => recordQuoteDecision(String(row.id), { decision: 'rejected', summary }), t('سُجّل الرفض', 'Rejection recorded'))}>
                {t('تسجيل رفض', 'Record rejection')}
              </Button>
            </>
          ) : null}
          {can('contracts.manage') && status === 'accepted' ? (
            <Button disabled={busy} onClick={() => onBusy(() => createContract(String(row.id)), t('تم تجهيز العقد', 'Contract prepared'))}>
              {t('تجهيز عقد', 'Prepare contract')}
            </Button>
          ) : null}
          <a className="inline-flex h-10 items-center rounded border border-outline-variant px-3 font-label text-label-sm text-primary" href={quotationPdfHref(String(row.id))}>
            {t('تنزيل PDF', 'Download PDF')}
          </a>
        </div>
      </section>
      <article className="overflow-x-auto rounded-md border border-outline-variant bg-surface">
        <table className="quotes-table">
          <thead>
            <tr>
              <th>{t('البند', 'Item')}</th>
              <th>{t('الكمية', 'Qty')}</th>
              {flags.selling ? <th>{t('سعر الوحدة', 'Unit')}</th> : null}
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr key={String(line.id)}>
                <td className="whitespace-normal font-body text-body-sm">{line.description}</td>
                <td className="font-mono" dir="ltr">{line.quantity}</td>
                {flags.selling ? <td className="font-mono" dir="ltr">{line.unit_price}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      </article>
      <article className="flex flex-col gap-3 rounded-md border border-outline-variant bg-surface p-6">
        <h2 className="font-headline text-headline-sm">{t('النطاق والشروط', 'Scope and terms')}</h2>
        <TextAreaField label={t('النطاق', 'Scope')} value={scope} disabled={!editable} onChange={(e) => { setScope(e.target.value); mark(); }} />
        <TextAreaField label={t('الاستثناءات', 'Exclusions')} value={exclusions} disabled={!editable} onChange={(e) => { setExclusions(e.target.value); mark(); }} />
        <TextAreaField label={t('الشروط', 'Terms')} value={terms} disabled={!editable} onChange={(e) => { setTerms(e.target.value); mark(); }} />
        <TextField label={t('الصلاحية', 'Valid until')} value={validUntil} disabled={!editable} onChange={(e) => { setValidUntil(e.target.value); mark(); }} />
        {editable ? (
          <Button disabled={busy} onClick={() => onBusy(async () => { await patchQuotation(String(row.id), { scopeText: scope, exclusionsText: exclusions, termsText: terms, validUntil }); onDirty(false); }, t('تم الحفظ', 'Saved'))}>
            {t('حفظ العرض', 'Save quotation')}
          </Button>
        ) : null}
        {(status === 'sent' || status === 'negotiation') && can('quotations.manage') ? (
          <TextAreaField label={t('ملخص رد العميل', 'Customer response summary')} value={summary} onChange={(e) => setSummary(e.target.value)} />
        ) : null}
      </article>
      {((row.versions as Array<Record<string, string>>) || []).length > 1 ? (
        <article className="rounded-md border border-outline-variant bg-surface p-6">
          <h2 className="font-headline text-headline-sm">{t('إصدارات العرض', 'Quotation versions')}</h2>
          <ul className="mt-2 flex flex-col gap-1 font-caption text-caption">
            {((row.versions as Array<Record<string, string>>) || []).map((ver) => (
              <li key={String(ver.id)} className="flex justify-between gap-2">
                <span className="font-mono" dir="ltr">R{ver.revision_no}</span>
                <span>{statusLabel(ver.status, lang)}</span>
              </li>
            ))}
          </ul>
        </article>
      ) : null}
      {((row.communications as Array<Record<string, string>>) || []).length ? (
        <article className="rounded-md border border-outline-variant bg-surface p-6">
          <h2 className="font-headline text-headline-sm">{t('سجل التواصل', 'Communications')}</h2>
          <ul className="mt-2 flex flex-col gap-2">
            {((row.communications as Array<Record<string, string>>) || []).map((item, index) => (
              <li key={String(item.id || index)} className="rounded border border-outline-variant p-2 font-body text-body-sm">
                {String(item.channel || '')} · {String(item.summary || item.notes || '—')}
              </li>
            ))}
          </ul>
        </article>
      ) : null}
      {((row.decisions as Array<Record<string, string>>) || []).length ? (
        <article className="rounded-md border border-outline-variant bg-surface p-6">
          <h2 className="font-headline text-headline-sm">{t('قرارات العميل', 'Customer decisions')}</h2>
          <ul className="mt-2 flex flex-col gap-2 font-caption text-caption">
            {((row.decisions as Array<Record<string, string>>) || []).map((item) => (
              <li key={String(item.id)}>{statusLabel(item.decision, lang)} · {String(item.notes || '')}</li>
            ))}
          </ul>
        </article>
      ) : null}
    </div>
  );
}
