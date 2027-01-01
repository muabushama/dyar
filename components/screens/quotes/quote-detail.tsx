'use client';

import { useState } from 'react';
import { Button, StatusBadge, TextAreaField, TextField } from '@/components/ui';
import type { Lang } from '@/lib/dyar-types';
import {
  approveQuotation,
  createContract,
  downloadQuotationPdf,
  patchQuotation,
  recordQuoteDecision,
  sendQuotation,
  submitQuotation,
} from '@/lib/quotes-api';
import { moneyAdd, moneyFromInput } from '@/lib/money';
import { QuotesWorkflow, STATUS_LABELS, activityLabel, egpDisplay, qtyDisplay, quotesDate, statusLabel, tFor } from './quotes-ui';

export function QuotationDetail({
  lang,
  row,
  can,
  busy,
  onBusy,
  onDirty,
  onOpenContract,
}: {
  lang: Lang;
  row: Record<string, unknown>;
  can: (code: string) => boolean;
  busy: boolean;
  onBusy: (fn: () => Promise<unknown>, ok: string, after?: (result: unknown) => void) => void;
  onDirty: (dirty: boolean) => void;
  onOpenContract?: (id: string) => void;
}) {
  const t = tFor(lang);
  const status = String(row.status || '');
  const editable = can('quotations.manage') && ['draft', 'pending_approval', 'negotiation'].includes(status);
  const [scope, setScope] = useState(String(row.scope_text || ''));
  const [exclusions, setExclusions] = useState(String(row.exclusions_text || ''));
  const [terms, setTerms] = useState(String(row.terms_text || ''));
  const [validUntil, setValidUntil] = useState(String(row.valid_until || '').slice(0, 10));
  const [summary, setSummary] = useState('');
  const [pdfBusy, setPdfBusy] = useState(false);
  const lines = (row.lines as Array<Record<string, string>>) || [];
  const flags = (row.financial || {}) as Record<string, boolean>;
  const quoteDiscount = moneyFromInput(String(row.discount_total || '0'));
  const quoteTax = moneyFromInput(String(row.tax_total || '0'));
  const quoteSelling = moneyFromInput(String(row.selling_total || '0'));
  const quoteGross = moneyAdd(quoteSelling, quoteDiscount);
  const quotePayable = moneyAdd(quoteSelling, quoteTax);
  const locked = ['accepted', 'superseded', 'rejected'].includes(status);

  const currentId =
    status === 'accepted' ? 'accepted' : ['approved', 'sent', 'negotiation'].includes(status) ? 'quote_ok' : 'quote_draft';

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
            <div><dt>{t('الوحدة', 'Unit')}</dt><dd>{String(row.unit_name || '—')}</dd></div>
            <div><dt>{t('نسخة التسعير', 'Pricing version')}</dt><dd className="font-mono" dir="ltr">{row.pricing_version_no ? `V${row.pricing_version_no}` : '—'}</dd></div>
            <div><dt>{t('المقايسة', 'BOQ')}</dt><dd className="font-mono" dir="ltr">{String(row.boq_code || '—')}</dd></div>
            <div><dt>{t('تاريخ الإصدار', 'Issue date')}</dt><dd className="font-mono" dir="ltr">{quotesDate(row.created_at, lang)}</dd></div>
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
            <Button
              disabled={busy}
              onClick={() =>
                onBusy(
                  () => createContract(String(row.id)),
                  t('تم تجهيز العقد', 'Contract prepared'),
                  (result) => {
                    const id = result && typeof result === 'object' ? String((result as { id?: string }).id || '') : '';
                    if (id && onOpenContract) onOpenContract(id);
                  }
                )
              }
            >
              {t('تجهيز عقد', 'Prepare contract')}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            disabled={busy || pdfBusy}
            onClick={() =>
              onBusy(async () => {
                setPdfBusy(true);
                try {
                  await downloadQuotationPdf(String(row.id), `${String(row.quote_code || 'quotation')}.pdf`);
                } finally {
                  setPdfBusy(false);
                }
              }, t('تم تنزيل PDF', 'PDF downloaded'))
            }
          >
            {pdfBusy ? t('جاري التنزيل…', 'Downloading…') : t('تنزيل PDF', 'Download PDF')}
          </Button>
        </div>
      </section>
      <details className="rounded-md border border-outline-variant bg-surface p-4">
        <summary className="cursor-pointer font-headline text-title-lg text-on-surface">
          {t('مسار الاعتماد والمستندات', 'Approval workflow and documents')}
        </summary>
        <div className="mt-4">
          <QuotesWorkflow
            lang={lang}
            currentId={currentId}
            nextAction={
              status === 'draft'
                ? t('استكمال البيانات التجارية ثم الإرسال للاعتماد', 'Complete commercial data then submit for approval')
                : status === 'pending_approval'
                  ? t('اعتماد العرض', 'Approve the quotation')
                  : status === 'approved'
                    ? t('إرسال العرض للعميل', 'Send the quotation to the customer')
                    : status === 'sent' || status === 'negotiation'
                      ? t('تسجيل قرار العميل', 'Record the customer decision')
                      : status === 'accepted'
                        ? t('تجهيز العقد من العرض المقبول', 'Prepare a contract from the accepted quotation')
                        : undefined
            }
            blockedReason={locked ? t('العرض مغلق. التعديل يتطلب مراجعة معتمدة حسب دورة الاعتماد.', 'This quotation is locked. Changes require an authorized revision.') : undefined}
          />
        </div>
      </details>

      <article className="quotes-sheet-wrap overflow-x-auto rounded-md border border-outline-variant bg-surface">
        <header className="border-b border-outline-variant px-4 py-3">
          <h2 className="font-headline text-headline-sm">{t('بنود عرض السعر للعميل', 'Customer quotation items')}</h2>
        </header>
        <table className="quotes-sheet">
          <thead>
            <tr>
              <th>{t('الكود', 'Code')}</th>
              <th className="quotes-desc">{t('بيان الأعمال', 'Description')}</th>
              <th className="quotes-num" dir="ltr">{t('الكمية', 'Qty')}</th>
              <th>{t('الوحدة', 'UoM')}</th>
              {flags.selling ? <th className="quotes-num" dir="ltr">{t('سعر الوحدة (ج.م)', 'Unit (EGP)')}</th> : null}
              {flags.selling ? <th className="quotes-num" dir="ltr">{t('الإجمالي (ج.م)', 'Total (EGP)')}</th> : null}
              {flags.selling ? <th className="quotes-num" dir="ltr">{t('خصم', 'Discount')}</th> : null}
              {flags.selling ? <th className="quotes-num" dir="ltr">{t('ضريبة', 'Tax')}</th> : null}
            </tr>
          </thead>
          <tbody>
            {lines.length === 0 ? (
              <tr><td colSpan={4} className="px-3 py-4 text-on-surface-variant">{t('لا بنود', 'No lines')}</td></tr>
            ) : lines.map((line) => (
              <tr key={String(line.id)}>
                <td className="font-mono font-bold text-primary" dir="ltr">{line.item_code || '—'}</td>
                <td className="quotes-desc font-body text-body-sm">{line.description}</td>
                <td className="quotes-num font-mono" dir="ltr">{qtyDisplay(line.quantity)}</td>
                <td>{line.uom || '—'}</td>
                {flags.selling ? <td className="font-mono" dir="ltr">{egpDisplay(line.unit_price ?? line.selling_unit_price, lang)}</td> : null}
                {flags.selling ? <td className="font-mono" dir="ltr">{egpDisplay(line.line_sell, lang)}</td> : null}
                {flags.selling ? <td className="font-mono" dir="ltr">{egpDisplay(line.discount_amount, lang, { unit: false })}</td> : null}
                {flags.selling ? <td className="font-mono" dir="ltr">{egpDisplay(line.tax_amount, lang, { unit: false })}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
        {flags.selling ? (
          <div className="quotes-sum border-t border-outline-variant px-4 py-3">
            <div><span className="font-caption text-caption">{t('الإجمالي الفرعي', 'Subtotal')}</span><p className="font-mono" dir="ltr">{egpDisplay(quoteGross, lang)}</p></div>
            <div><span className="font-caption text-caption">{t('الخصم', 'Discount')}</span><p className="font-mono" dir="ltr">{egpDisplay(quoteDiscount, lang)}</p></div>
            <div><span className="font-caption text-caption">{t('الضريبة', 'Tax')}</span><p className="font-mono" dir="ltr">{egpDisplay(quoteTax, lang)}</p></div>
            <div><span className="font-caption text-caption">{t('المبلغ النهائي', 'Final amount')}</span><p className="font-mono font-bold text-primary" dir="ltr">{egpDisplay(quotePayable, lang)}</p></div>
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
              <TextAreaField label={t('الشروط التجارية ومدة التنفيذ وجدول الدفعات المقترح', 'Commercial terms, proposed duration and payment schedule')} value={terms} onChange={(e) => { setTerms(e.target.value); onDirty(true); }} />
              <TextField type="date" label={t('الصلاحية / الانتهاء', 'Validity / expiry')} value={validUntil} onChange={(e) => { setValidUntil(e.target.value); onDirty(true); }} />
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
