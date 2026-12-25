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
import { STATUS_LABELS, activityLabel, egpDisplay, qtyDisplay, quotesDate, statusLabel, tFor } from './quotes-ui';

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
  const [validUntil, setValidUntil] = useState(String(row.valid_until || '').slice(0, 10));
  const [summary, setSummary] = useState('');
  const lines = (row.lines as Array<Record<string, string>>) || [];
  const flags = (row.financial || {}) as Record<string, boolean>;
  const locked = ['accepted', 'superseded', 'rejected'].includes(status);

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-wrap items-start justify-between gap-4 rounded-md border border-outline-variant bg-surface p-6">
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-headline text-headline-md">
              {t('عرض السعر:', 'Quotation:')} <span className="font-mono font-bold text-primary" dir="ltr">{String(row.quote_code)}</span>
              {row.revision_no ? <span className="font-mono text-on-surface-variant" dir="ltr"> (V{String(row.revision_no)})</span> : null}
            </h1>
            <StatusBadge tone={STATUS_LABELS[status]?.tone || 'neutral'}>{statusLabel(status, lang)}</StatusBadge>
            {locked ? <span className="quotes-lock">{t('مغلق', 'Locked')}</span> : null}
          </div>
          <dl className="quotes-dl">
            <div><dt>{t('العميل', 'Customer')}</dt><dd>{String(row.customer_name || '—')}</dd></div>
            <div><dt>{t('المشروع', 'Project')}</dt><dd className="font-mono" dir="ltr">{String(row.project_code || '—')}</dd></div>
            <div>
              <dt>{t('إجمالي البيع', 'Selling total')}</dt>
              <dd className="font-mono" dir="ltr">{egpDisplay(row.selling_total, lang, { hidden: !flags.selling })}</dd>
            </div>
            <div><dt>{t('الصلاحية', 'Valid until')}</dt><dd className="font-mono" dir="ltr">{quotesDate(row.valid_until, lang)}</dd></div>
          </dl>
        </div>
        <div className="flex flex-wrap gap-2">
          {can('quotations.manage') && status === 'draft' ? (
            <Button disabled={busy} onClick={() => onBusy(() => submitQuotation(String(row.id)), t('أُرسل للاعتماد', 'Submitted'))}>{t('إرسال للاعتماد', 'Submit for approval')}</Button>
          ) : null}
          {can('quotations.approve') && status === 'pending_approval' ? (
            <Button disabled={busy} onClick={() => onBusy(() => approveQuotation(String(row.id)), t('تم الاعتماد', 'Approved'))}>{t('اعتماد', 'Approve')}</Button>
          ) : null}
          {can('quotations.send') && status === 'approved' ? (
            <Button disabled={busy} onClick={() => onBusy(() => sendQuotation(String(row.id)), t('تم الإرسال', 'Sent'))}>{t('إرسال للعميل', 'Send to customer')}</Button>
          ) : null}
          {can('contracts.manage') && status === 'accepted' ? (
            <Button disabled={busy} onClick={() => onBusy(() => createContract(String(row.id)), t('تم تجهيز العقد', 'Contract prepared'))}>{t('تجهيز عقد', 'Prepare contract')}</Button>
          ) : null}
          <a className="inline-flex h-10 items-center rounded border border-outline-variant px-3 font-label text-label-sm text-primary" href={quotationPdfHref(String(row.id))}>
            {t('تنزيل PDF', 'Download PDF')}
          </a>
        </div>
      </section>

      <article className="overflow-x-auto rounded-md border border-outline-variant bg-surface">
        <header className="border-b border-outline-variant px-4 py-3">
          <h2 className="font-headline text-headline-sm">{t('بنود عرض السعر للعميل', 'Customer quotation items')}</h2>
        </header>
        <table className="quotes-sheet">
          <thead>
            <tr>
              <th>{t('الكود', 'Code')}</th>
              <th>{t('بيان الأعمال', 'Description')}</th>
              <th>{t('الكمية', 'Qty')}</th>
              <th>{t('الوحدة', 'UoM')}</th>
              {flags.selling ? <th>{t('سعر الوحدة (ج.م)', 'Unit (EGP)')}</th> : null}
              {flags.selling ? <th>{t('الإجمالي (ج.م)', 'Total (EGP)')}</th> : null}
            </tr>
          </thead>
          <tbody>
            {lines.length === 0 ? (
              <tr><td colSpan={4} className="px-3 py-4 text-on-surface-variant">{t('لا بنود', 'No lines')}</td></tr>
            ) : lines.map((line) => (
              <tr key={String(line.id)}>
                <td className="font-mono font-bold text-primary" dir="ltr">{line.item_code || '—'}</td>
                <td className="whitespace-normal font-body text-body-sm">{line.description}</td>
                <td className="font-mono" dir="ltr">{qtyDisplay(line.quantity)}</td>
                <td>{line.uom || '—'}</td>
                {flags.selling ? <td className="font-mono" dir="ltr">{egpDisplay(line.unit_price ?? line.selling_unit_price, lang)}</td> : null}
                {flags.selling ? <td className="font-mono" dir="ltr">{egpDisplay(line.line_sell, lang)}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
        {flags.selling ? (
          <div className="flex justify-end border-t border-outline-variant px-4 py-3 font-mono text-headline-sm font-bold text-primary" dir="ltr">
            {t('الإجمالي:', 'Total:')} {egpDisplay(row.selling_total, lang)}
          </div>
        ) : null}
      </article>

      <article className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {editable ? (
          <>
            <div className="flex flex-col gap-3 rounded-md border border-outline-variant bg-surface p-6">
              <h2 className="font-headline text-headline-sm">{t('نطاق الأعمال والشروط', 'Scope and terms')}</h2>
              <TextAreaField label={t('النطاق', 'Scope')} value={scope} onChange={(e) => { setScope(e.target.value); onDirty(true); }} />
              <TextAreaField label={t('الاستثناءات', 'Exclusions')} value={exclusions} onChange={(e) => { setExclusions(e.target.value); onDirty(true); }} />
              <TextAreaField label={t('الشروط', 'Terms')} value={terms} onChange={(e) => { setTerms(e.target.value); onDirty(true); }} />
              <TextField type="date" label={t('الصلاحية', 'Valid until')} value={validUntil} onChange={(e) => { setValidUntil(e.target.value); onDirty(true); }} />
              <Button disabled={busy} onClick={() => onBusy(async () => { await patchQuotation(String(row.id), { scopeText: scope, exclusionsText: exclusions, termsText: terms, validUntil }); onDirty(false); }, t('تم الحفظ', 'Saved'))}>{t('حفظ العرض', 'Save quotation')}</Button>
            </div>
          </>
        ) : (
          <>
            <div className="quotes-readonly"><span>{t('نطاق الأعمال', 'Scope')}</span><p className="font-body text-body-sm whitespace-pre-wrap">{scope || '—'}</p></div>
            <div className="quotes-readonly"><span>{t('الاستثناءات', 'Exclusions')}</span><p className="font-body text-body-sm whitespace-pre-wrap">{exclusions || '—'}</p></div>
            <div className="quotes-readonly"><span>{t('الشروط التجارية', 'Commercial terms')}</span><p className="font-body text-body-sm whitespace-pre-wrap">{terms || '—'}</p></div>
          </>
        )}
      </article>

      {(status === 'sent' || status === 'negotiation') && can('quotations.manage') ? (
        <article className="flex flex-col gap-3 rounded-md border border-outline-variant bg-surface p-6">
          <h2 className="font-headline text-headline-sm">{t('تسجيل رد العميل', 'Record customer response')}</h2>
          <TextAreaField label={t('ملخص رد العميل', 'Customer response summary')} value={summary} onChange={(e) => setSummary(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy || !summary} onClick={() => onBusy(() => recordQuoteDecision(String(row.id), { decision: 'accepted', summary }), t('سُجّل القبول', 'Acceptance recorded'))}>{t('تسجيل قبول', 'Record acceptance')}</Button>
            <Button variant="outline" disabled={busy || !summary} onClick={() => onBusy(() => recordQuoteDecision(String(row.id), { decision: 'negotiation', summary }), t('سُجّل التفاوض', 'Negotiation recorded'))}>{t('تسجيل تفاوض', 'Record negotiation')}</Button>
            <Button variant="outline" disabled={busy || !summary} onClick={() => onBusy(() => recordQuoteDecision(String(row.id), { decision: 'rejected', summary }), t('سُجّل الرفض', 'Rejection recorded'))}>{t('تسجيل رفض', 'Record rejection')}</Button>
          </div>
        </article>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <article className="rounded-md border border-outline-variant bg-surface p-6">
          <h2 className="font-headline text-headline-sm">{t('سجل الاعتماد والتواصل', 'Approval and communications')}</h2>
          <ul className="mt-3 flex flex-col gap-3">
            {((row.communications as Array<Record<string, string>>) || []).map((item, index) => (
              <li key={String(item.id || index)} className="flex items-start gap-2">
                <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-info" />
                <div>
                  <p className="font-body text-body-sm">{String(item.summary || '—')}</p>
                  <p className="font-caption text-caption text-on-surface-variant">{quotesDate(item.occurred_at || item.created_at, lang)} · {String(item.channel || '')}</p>
                </div>
              </li>
            ))}
            {((row.decisions as Array<Record<string, string>>) || []).map((item) => (
              <li key={String(item.id)} className="flex items-start gap-2">
                <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-success" />
                <div>
                  <p className="font-body text-body-sm">{activityLabel(item.decision, lang)}{item.notes ? ` · ${item.notes}` : ''}</p>
                  <p className="font-caption text-caption text-on-surface-variant">{quotesDate(item.decided_at, lang)}</p>
                </div>
              </li>
            ))}
            {!((row.communications as unknown[]) || []).length && !((row.decisions as unknown[]) || []).length ? (
              <li className="font-body text-body-sm text-on-surface-variant">{t('لا سجل تواصل بعد', 'No communications yet')}</li>
            ) : null}
          </ul>
        </article>
        <article className="rounded-md border border-outline-variant bg-surface p-6">
          <h2 className="font-headline text-headline-sm">{t('سجل النسخ', 'Version history')}</h2>
          <ul className="mt-3 flex flex-col gap-2">
            {((row.versions as Array<Record<string, string>>) || []).map((ver) => (
              <li key={String(ver.id)} className="flex items-center justify-between rounded border border-outline-variant px-3 py-2">
                <span className="font-mono text-caption" dir="ltr">V{ver.revision_no}</span>
                <StatusBadge tone={STATUS_LABELS[String(ver.status || '')]?.tone || 'neutral'}>{statusLabel(ver.status, lang)}</StatusBadge>
                <span className="font-caption text-caption">{quotesDate(ver.created_at, lang)}</span>
              </li>
            ))}
            {!((row.versions as unknown[]) || []).length ? <li className="font-body text-body-sm text-on-surface-variant">—</li> : null}
          </ul>
        </article>
      </div>
    </div>
  );
}
