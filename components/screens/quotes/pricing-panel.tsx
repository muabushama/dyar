'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, ErrorState, Skeleton, StatusBadge } from '@/components/ui';
import { isAccessDenied } from '@/lib/dyar-api';
import { queryCacheIdentity } from '@/lib/query-cache';
import { getSyncEpoch } from '@/lib/sync/session-epoch';
import { useResourceSync } from '@/lib/sync/use-resource-sync';
import { RESOURCE_FAMILIES } from '@/lib/sync/registry';
import type { Lang } from '@/lib/dyar-types';
import {
  approvePricingVersion,
  comparePricingVersions,
  createPricingVersion,
  createQuotation,
  getPricingRequest,
  getPricingVersion,
  listPricingRequests,
  savePricingLines,
  submitPricingVersion,
} from '@/lib/quotes-api';
import { computePricingLine, sumMoney } from '@/lib/quotes-calc';
import { CrmIcon, QuotesWorkflow, confirmDiscard, later, STATUS_LABELS, egpDisplay, qtyDisplay, statusLabel, tFor, TechToolbar, useDebouncedSearch } from './quotes-ui';

function MoneyCell({
  value,
  disabled,
  onChange,
}: {
  value: string;
  disabled: boolean;
  onChange: (next: string) => void;
}) {
  return (
    <input
      dir="ltr"
      inputMode="decimal"
      autoComplete="off"
      value={value}
      disabled={disabled}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

export function QuotesPricingPanel({
  lang,
  visible,
  can,
  recordId,
  onOpen,
  onOpenQuotation,
  drawerDirty,
  onToast,
}: {
  lang: Lang;
  visible: boolean;
  can: (code: string) => boolean;
  recordId?: string | null;
  onOpen: (id: string | null) => void;
  onOpenQuotation?: (id: string) => void;
  drawerDirty?: boolean;
  onToast?: (msg: string, tone?: 'success' | 'danger') => void;
}) {
  const t = tFor(lang);
  const { search, onSearch, q } = useDebouncedSearch();
  const [list, setList] = useState<Array<Record<string, unknown>>>([]);
  const [detail, setDetail] = useState<Record<string, unknown> | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Record<string, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [dirty, setDirty] = useState(false);
  const [mode, setMode] = useState<'sheet' | 'summary' | 'compare'>('sheet');
  const [siblings, setSiblings] = useState<Array<Record<string, string>>>([]);
  const [compareId, setCompareId] = useState('');
  const [compare, setCompare] = useState<Record<string, unknown> | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const gen = useRef(0);

  const load = useCallback(
    async (fresh = false) => {
      if (!can('pricing.read')) return;
      const n = ++gen.current;
      const epoch = getSyncEpoch();
      const identity = queryCacheIdentity();
      try {
        if (recordId) {
          const next = await getPricingVersion(recordId, fresh ? { skipCache: true } : {});
          if (n !== gen.current || epoch !== getSyncEpoch() || identity !== queryCacheIdentity()) return;
          setDetail(next);
          const requestId = String(next.request_id || '');
          if (requestId) {
            const req = await getPricingRequest(requestId, { skipCache: true });
            if (n !== gen.current) return;
            const versions = ((req.versions as Array<Record<string, string>>) || []).filter((v) => String(v.id) !== recordId);
            setSiblings(versions);
            if (versions.length && !compareId) setCompareId(String(versions[0].id));
          }
        } else {
          const page = await listPricingRequests({ q, limit: 25 }, fresh ? { skipCache: true } : {});
          if (n !== gen.current || epoch !== getSyncEpoch() || identity !== queryCacheIdentity()) return;
          setList(page.items || []);
        }
        setError(null);
      } catch (err) {
        if (n !== gen.current) return;
        setError(isAccessDenied(err) ? t('غير مصرح', 'Forbidden') : err instanceof Error ? err.message : t('تعذر التحميل', 'Unable to load'));
      } finally {
        if (n === gen.current) setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- omit t
    [can, q, recordId]
  );

  useEffect(() => {
    setDrafts({});
    setDirty(false);
  }, [recordId]);

  useEffect(() => {
    if (!visible) return;
    return later(() => void load());
  }, [visible, load]);

  useResourceSync([RESOURCE_FAMILIES.quotesPricing], {
    visible,
    dirty: dirty || Boolean(drawerDirty),
    onInvalidate: ({ fresh }) => void load(fresh),
    onConflict: () =>
      onToast?.(t('تم تحديث السجل من موظف آخر. احفظ مسودتك قبل إعادة التحميل.', 'Another employee updated this record. Keep your draft, then reload to inspect the latest version.')),
  });

  const flags = (detail?.financial || {}) as Record<string, boolean>;
  const lines = useMemo(() => ((detail?.lines || []) as Array<Record<string, string>>), [detail]);
  const liveLines = useMemo((): Array<Record<string, string>> => {
    return lines.map((line) => {
      const draft = drafts[String(line.id)] || {};
      const calc = computePricingLine({
        quantity: String(line.quantity || '0'),
        materialCost: draft.materialCost ?? String(line.material_cost || '0'),
        laborCost: draft.laborCost ?? String(line.labor_cost || '0'),
        otherCost: draft.otherCost ?? String(line.other_cost || '0'),
        sellingUnitPrice: draft.sellingUnitPrice ?? String(line.selling_unit_price || '0'),
        discountAmount: draft.discountAmount ?? String(line.discount_amount || '0'),
        taxAmount: draft.taxAmount ?? String(line.tax_amount || '0'),
      });
      return {
        ...line,
        unit_cost: calc.unitCost,
        line_cost: calc.lineCost,
        line_sell: calc.lineSell,
        estimated_profit: calc.estimatedProfit,
        margin: calc.margin,
        selling_unit_price: calc.sellingUnitPrice,
        discount_amount: calc.discountAmount,
        tax_amount: calc.taxAmount,
      };
    });
  }, [lines, drafts]);
  const totals = useMemo(
    () => ({
      cost_total: sumMoney(liveLines.map((line) => String(line.line_cost || '0'))),
      selling_total: sumMoney(liveLines.map((line) => String(line.line_sell || '0'))),
      discount_total: sumMoney(liveLines.map((line) => String(line.discount_amount || '0'))),
      tax_total: sumMoney(liveLines.map((line) => String(line.tax_amount || '0'))),
      profit_total: sumMoney(liveLines.map((line) => String(line.estimated_profit || '0'))),
    }),
    [liveLines]
  );
  const grouped = useMemo(() => {
    const next: Record<string, typeof liveLines> = {};
    for (const line of liveLines) {
      const key = String(line.work_category || 'other');
      next[key] = next[key] || [];
      next[key].push(line);
    }
    return next;
  }, [liveLines]);

  const missingSell = flags.selling
    ? liveLines.filter((line) => !line.selling_unit_price || String(line.selling_unit_price) === '0')
    : [];

  if (!visible) return null;
  if (error) return <ErrorState message={error} />;
  if (loading) return <Skeleton className="h-64" />;

  const colSpan = 5 + (flags.costs ? 5 : 0) + (flags.selling ? 4 : 0) + (flags.profits ? 1 : 0) + 2;

  return (
    <div className="flex flex-col gap-6">
      {!recordId ? (
        <>
          <div className="flex flex-col gap-1">
            <h1 className="font-headline text-headline-lg">{t('إعداد التسعير', 'Pricing workspace')}</h1>
            <p className="font-body text-body-md text-on-surface-variant">
              {t('افتح نسخة تسعير مكتملة أو قيد الإعداد لتعديل بنود التكلفة والبيع.', 'Open a pricing version to edit cost and selling lines.')}
            </p>
          </div>
          <TechToolbar search={search} onSearch={onSearch} searchLabel={t('بحث', 'Search')} />
          <div className="quotes-table-wrap overflow-x-auto rounded-md border border-outline-variant bg-surface">
            <table className="quotes-table">
              <thead>
                <tr>
                  <th>{t('الطلب', 'Request')}</th>
                  <th>{t('العميل', 'Customer')}</th>
                  <th>{t('المشروع', 'Project')}</th>
                  <th>{t('الحالة', 'Status')}</th>
                  <th>{t('الإجراءات', 'Actions')}</th>
                </tr>
              </thead>
              <tbody>
                {list.map((row) => (
                  <tr key={String(row.id)}>
                    <td className="font-mono font-bold text-primary" dir="ltr">{String(row.code)}</td>
                    <td>{String(row.customer_name || '—')}</td>
                    <td className="font-mono" dir="ltr">{String(row.project_code || '—')}</td>
                    <td>
                      <StatusBadge tone={STATUS_LABELS[String(row.status || '')]?.tone || 'neutral'}>{statusLabel(row.status, lang)}</StatusBadge>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="h-8 rounded border border-outline-variant px-2 font-label text-caption"
                        onClick={() => {
                          void getPricingRequest(String(row.id)).then((detailRow) => {
                            const versions = (detailRow.versions as Array<{ id: string }> | undefined) || [];
                            const latest = versions[versions.length - 1];
                            onOpen(latest?.id || String(row.id));
                          });
                        }}
                      >
                        {t('فتح مساحة التسعير', 'Open workspace')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <>
          <section className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex flex-col gap-1">
              <QuotesWorkflow
                lang={lang}
                currentId={String(detail?.status) === 'approved' ? 'pricing_ok' : String(detail?.status) === 'pending_approval' ? 'pricing_ok' : 'draft'}
                nextAction={
                  String(detail?.status) === 'draft'
                    ? t('حفظ التكاليف ثم الإرسال للاعتماد', 'Save costs then submit for approval')
                    : String(detail?.status) === 'pending_approval'
                      ? t('اعتماد نسخة التسعير', 'Approve this pricing version')
                      : t('إنشاء عرض سعر من النسخة المعتمدة', 'Create a quotation from the approved version')
                }
                blockedReason={
                  String(detail?.status) !== 'draft' && (flags.costsUpdate || flags.sellingUpdate)
                    ? t('النسخة غير قابلة للتعديل لأنها ليست مسودة. أنشئ مراجعة جديدة.', 'This version is not editable because it is not a draft. Create a new revision.')
                    : !flags.costsUpdate && !flags.sellingUpdate
                      ? t('التعديل غير متاح: صلاحية التسعير غير ممنوحة.', 'Editing is unavailable: pricing permission is missing.')
                      : undefined
                }
              />
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-headline text-headline-lg">
                  {t('إعداد التسعير:', 'Pricing workspace:')}{' '}
                  <span className="font-mono" dir="ltr">V{String(detail?.version_no || '')}</span>
                </h1>
                <span className="rounded bg-surface-muted px-2 py-0.5 font-mono text-caption" dir="ltr">
                  {String((detail as { request_id?: string })?.request_id || '').slice(0, 8)}
                </span>
                {flags.costs || flags.selling ? (
                  <span className="rounded-full bg-success-container px-2 py-0.5 font-label text-caption text-on-success-container">
                    {t('صلاحية تسعير وتكاليف مفعلة', 'Pricing and cost access enabled')}
                  </span>
                ) : (
                  <span className="rounded-full bg-surface-muted px-2 py-0.5 font-label text-caption">
                    {t('عرض مقيد الصلاحية المالية', 'Restricted financial view')}
                  </span>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="quotes-back" onClick={() => { if (dirty && !confirmDiscard(true, t)) return; onOpen(null); }}>
                {t('رجوع', 'Back')}
              </button>
              {mode !== 'sheet' ? (
                <Button type="button" variant="outline" onClick={() => setMode('sheet')}>{t('جدول البنود', 'Line sheet')}</Button>
              ) : null}
              {flags.costs || flags.selling ? (
                <Button type="button" variant="outline" onClick={() => setMode('summary')}>{t('الملخص المالي', 'Financial summary')}</Button>
              ) : null}
              {siblings.length ? (
                <Button type="button" variant="outline" onClick={() => setMode('compare')}>{t('مقارنة النسخ', 'Compare versions')}</Button>
              ) : null}
              {can('pricing.manage') && detail?.status === 'draft' ? (
                <Button
                  type="button"
                  disabled={!dirty}
                  onClick={async () => {
                    const payload = Object.entries(drafts).map(([id, values]) => ({ id, ...values }));
                    try {
                      await savePricingLines(recordId, payload);
                      setDirty(false);
                      setDrafts({});
                      onToast?.(t('تم الحفظ', 'Saved'));
                      void load(true);
                    } catch (err) {
                      onToast?.(err instanceof Error ? err.message : t('تعذر الحفظ', 'Save failed'), 'danger');
                    }
                  }}
                >
                  {t('حفظ', 'Save')}
                </Button>
              ) : null}
              {can('pricing.manage') && detail?.status === 'draft' ? (
                <Button type="button" variant="outline" onClick={() => void submitPricingVersion(recordId).then(() => load(true))}>
                  {t('إرسال للاعتماد', 'Submit')}
                </Button>
              ) : null}
              {can('pricing.approve') && detail?.status === 'pending_approval' ? (
                <Button type="button" onClick={() => void approvePricingVersion(recordId).then(() => load(true))}>
                  {t('اعتماد التسعير', 'Approve pricing')}
                </Button>
              ) : null}
              {can('pricing.manage') && detail?.status === 'approved' ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    const requestId = String(detail?.request_id || '');
                    if (!requestId) return;
                    void createPricingVersion(requestId)
                      .then((created) => {
                        const id = (created as { id?: string }).id;
                        onToast?.(t('تم إنشاء مراجعة تسعير جديدة', 'New pricing revision created'));
                        if (id) onOpen(id);
                      })
                      .catch((err) => onToast?.(err instanceof Error ? err.message : t('تعذر إنشاء المراجعة', 'Could not create revision'), 'danger'));
                  }}
                >
                  {t('مراجعة تسعير جديدة', 'New pricing revision')}
                </Button>
              ) : null}
              {can('quotations.manage') && detail?.status === 'approved' ? (
                <Button
                  type="button"
                  onClick={() => {
                    void createQuotation({ pricingVersionId: recordId })
                      .then((created) => {
                        const id = (created as { id?: string }).id;
                        onToast?.(t('تم إنشاء العرض', 'Quotation created'));
                        if (id && onOpenQuotation) onOpenQuotation(id);
                      })
                      .catch((err) => onToast?.(err instanceof Error ? err.message : t('تعذر إنشاء العرض', 'Could not create quotation'), 'danger'));
                  }}
                >
                  {t('إنشاء عرض سعر', 'Create quotation')}
                </Button>
              ) : null}
            </div>
          </section>

          {mode === 'summary' ? (
            <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              {flags.costs ? (
                <article className="rounded-md border border-outline-variant bg-surface p-6">
                  <header className="mb-3 flex items-center justify-between border-b border-outline-variant pb-2">
                    <h2 className="font-headline text-headline-sm">{t('ملخص التكاليف المقدرة', 'Estimated cost summary')}</h2>
                    <CrmIcon name="account_balance_wallet" className="text-[20px]" />
                  </header>
                  <div className="flex items-center justify-between pt-2">
                    <span className="font-headline text-label-md">{t('إجمالي التكلفة المقدرة', 'Estimated cost total')}</span>
                    <span className="font-mono text-headline-sm font-bold" dir="ltr">{egpDisplay(totals.cost_total, lang)}</span>
                  </div>
                </article>
              ) : null}
              {flags.selling ? (
                <article className="rounded-md border border-outline-variant bg-surface p-6">
                  <header className="mb-3 flex items-center justify-between border-b border-outline-variant pb-2">
                    <h2 className="font-headline text-headline-sm">{t('ملخص القيمة التجارية للعميل', 'Customer commercial value')}</h2>
                    <CrmIcon name="receipt_long" className="text-[20px] text-primary" />
                  </header>
                  <div className="flex flex-col gap-2 pt-2">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-label text-label-sm">{t('الخصم', 'Discount')}</span>
                      <span className="quotes-num" dir="ltr">{egpDisplay(totals.discount_total, lang)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-label text-label-sm">{t('الضريبة', 'Tax')}</span>
                      <span className="quotes-num" dir="ltr">{egpDisplay(totals.tax_total, lang)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-headline text-label-md text-primary">{t('المبلغ النهائي لعرض السعر', 'Quotation final amount')}</span>
                      <span className="font-mono text-headline-sm font-bold text-primary quotes-num" dir="ltr">{egpDisplay(totals.selling_total, lang)}</span>
                    </div>
                  </div>
                </article>
              ) : null}
              {flags.profits ? (
                <article className="rounded-md border border-success bg-surface p-6">
                  <header className="mb-3 flex items-center justify-between border-b border-outline-variant pb-2">
                    <h2 className="font-headline text-headline-sm">{t('الربح والهامش التقديري', 'Estimated profit and margin')}</h2>
                    <span className="rounded-full bg-success-container px-2 py-0.5 font-label text-caption text-on-success-container">{t('للمديرين المخولين فقط', 'Authorized managers only')}</span>
                  </header>
                  <div className="rounded bg-success-container p-4">
                    <div className="flex items-center justify-between">
                      <span>{t('صافي الربح التقديري', 'Estimated net profit')}</span>
                      <span className="font-mono text-headline-md font-bold text-success" dir="ltr">{egpDisplay(totals.profit_total, lang)}</span>
                    </div>
                  </div>
                </article>
              ) : null}
            </section>
          ) : null}

          {mode === 'compare' ? (
            <section className="flex flex-col gap-4">
              <div className="grid grid-cols-1 items-end gap-3 rounded-md border border-outline-variant bg-surface p-4 md:grid-cols-3">
                <div className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-on-surface-variant">{t('النسخة الحالية', 'Current version')}</span>
                  <span className="font-mono">V{String(detail?.version_no)}</span>
                </div>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-on-surface-variant">{t('النسخة المقارنة', 'Compare with')}</span>
                  <select
                    className="h-10 rounded border border-outline-variant bg-surface px-3 font-mono text-body-sm"
                    value={compareId}
                    onChange={(event) => setCompareId(event.target.value)}
                  >
                    {siblings.map((ver) => (
                      <option key={ver.id} value={ver.id}>V{ver.version_no}</option>
                    ))}
                  </select>
                </label>
                <Button
                  type="button"
                  onClick={() => {
                    if (!compareId) return;
                    void comparePricingVersions(compareId, recordId).then(setCompare);
                  }}
                >
                  {t('عرض المقارنة', 'Show comparison')}
                </Button>
              </div>
              {compare ? (
                <div className="overflow-x-auto rounded-md border border-outline-variant bg-surface">
                  <table className="quotes-sheet">
                    <thead>
                      <tr>
                        <th>{t('الكود', 'Code')}</th>
                        <th className="quotes-desc">{t('بيان الأعمال', 'Description')}</th>
                        <th className="quotes-num" dir="ltr">{t('إجمالي البيع (سابق)', 'Prior selling')}</th>
                        <th className="quotes-num" dir="ltr">{t('إجمالي البيع (حالي)', 'Current selling')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {((((compare.right as Record<string, unknown>)?.lines || []) as Array<Record<string, string>>)).map((line) => {
                        const leftLines = (((compare.left as Record<string, unknown>)?.lines || []) as Array<Record<string, string>>);
                        const prior = leftLines.find((item) => item.item_code === line.item_code) || leftLines.find((item) => item.id === line.id);
                        return (
                          <tr key={String(line.id)}>
                            <td className="font-mono text-primary" dir="ltr">{line.item_code || '—'}</td>
                            <td className="quotes-desc">{line.description}</td>
                            <td className="font-mono" dir="ltr">{flags.selling ? egpDisplay(prior?.line_sell, lang) : t('غير مصرح', 'Unauthorized')}</td>
                            <td className="font-mono" dir="ltr">{flags.selling ? egpDisplay(line.line_sell, lang) : t('غير مصرح', 'Unauthorized')}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </section>
          ) : null}

          {mode === 'sheet' && !flags.costs && !flags.selling ? (
            <>
              <section className="flex items-start gap-3 rounded-md border border-danger bg-danger-container p-6">
                <CrmIcon name="lock" className="text-[22px]" />
                <div>
                  <h2 className="font-headline text-headline-md">{t('البيانات المالية والتكاليف الداخلية مقيدة الصلاحية', 'Financial data and internal costs are restricted')}</h2>
                  <p className="font-body text-body-sm">{t('يتم عرض النطاق الفني والكميات المعتمدة فقط.', 'Only technical scope and approved quantities are shown.')}</p>
                </div>
              </section>
              <div className="overflow-x-auto rounded-md border border-outline-variant bg-surface">
                <table className="quotes-sheet">
                  <thead>
                    <tr>
                      <th>{t('الكود', 'Code')}</th>
                      <th>{t('بيان الأعمال', 'Description')}</th>
                      <th>{t('الفئة', 'Category')}</th>
                      <th>{t('الكمية', 'Qty')}</th>
                      <th>{t('حالة التسعير', 'Pricing status')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((line) => (
                      <tr key={String(line.id)}>
                        <td className="font-mono font-bold text-primary" dir="ltr">{line.item_code || '—'}</td>
                        <td className="quotes-desc">{line.description}</td>
                        <td>{line.work_category || '—'}</td>
                        <td className="font-mono" dir="ltr">{qtyDisplay(line.quantity)}</td>
                        <td><span className="quotes-lock">{t('مقيد الصلاحية', 'Restricted')}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}

          {mode === 'sheet' && (flags.costs || flags.selling) ? (
            <>
              {dirty ? (
                <section className="flex items-center justify-between gap-3 rounded-md border border-warning bg-warning-container px-4 py-2">
                  <span className="font-body text-body-sm">{t('تغييرات غير محفوظة — المعاينة محدّثة محلياً حتى الحفظ.', 'Unsaved changes — preview updates locally until you save.')}</span>
                </section>
              ) : null}
              {missingSell.length ? (
                <section className="flex items-center justify-between gap-3 rounded-md border border-warning bg-warning-container px-4 py-2">
                  <span className="font-body text-body-sm">
                    {t('يوجد بند بسعر بيع مفقود أو صفر — يرجى استكمال التسعير قبل الإرسال للاعتماد.', 'A line has a missing or zero selling price — complete pricing before submit.')}
                  </span>
                </section>
              ) : null}
              <div className="quotes-sheet-wrap max-h-[540px] overflow-auto rounded-md border border-outline-variant bg-surface">
                <table className="quotes-sheet">
                  <thead>
                    <tr>
                      <th className="quotes-code">{t('الكود', 'Code')}</th>
                      <th className="quotes-desc">{t('بيان الأعمال والمرجع', 'Description')}</th>
                      <th>{t('الفئة', 'Category')}</th>
                      <th className="quotes-num" dir="ltr">{t('الكمية', 'Qty')}</th>
                      <th>{t('الوحدة', 'UoM')}</th>
                      {flags.costs ? <th className="quotes-num" dir="ltr">{t('تكلفة المواد', 'Material')}</th> : null}
                      {flags.costs ? <th className="quotes-num" dir="ltr">{t('تكلفة العمالة', 'Labor')}</th> : null}
                      {flags.costs ? <th className="quotes-num" dir="ltr">{t('تكاليف مباشرة أخرى', 'Other')}</th> : null}
                      {flags.costs ? <th className="quotes-num" dir="ltr">{t('تكلفة الوحدة', 'Unit cost')}</th> : null}
                      {flags.costs ? <th className="quotes-num" dir="ltr">{t('إجمالي التكلفة', 'Line cost')}</th> : null}
                      {flags.selling ? <th className="quotes-num" dir="ltr">{t('سعر البيع/وحدة', 'Selling / unit')}</th> : null}
                      {flags.selling ? <th className="quotes-num" dir="ltr">{t('إجمالي البيع', 'Line sell')}</th> : null}
                      {flags.selling ? <th className="quotes-num" dir="ltr">{t('خصم مصرّح', 'Authorized discount')}</th> : null}
                      {flags.selling ? <th className="quotes-num" dir="ltr">{t('ضريبة', 'Tax')}</th> : null}
                      {flags.profits ? <th className="quotes-num" dir="ltr">{t('الربح / الهامش', 'Profit / margin')}</th> : null}
                      <th>{t('مرجع عرض المورد', 'Supplier quote')}</th>
                      <th>{t('ملاحظات', 'Notes')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(grouped).flatMap(([category, groupLines]) => {
                      const header = (
                        <tr key={`g-${category}`} className="bg-surface-muted">
                          <td colSpan={colSpan}>
                            <button
                              type="button"
                              className="flex w-full items-center justify-between font-headline text-label-md"
                              onClick={() => setCollapsed((c) => ({ ...c, [category]: !c[category] }))}
                            >
                              <span>{category} — {groupLines.length}</span>
                              <CrmIcon name={collapsed[category] ? 'expand_more' : 'expand_less'} className="text-[18px]" />
                            </button>
                          </td>
                        </tr>
                      );
                      if (collapsed[category]) return [header];
                      const groupCost = sumMoney(groupLines.map((line) => String(line.line_cost || '0')));
                      const groupSell = sumMoney(groupLines.map((line) => String(line.line_sell || '0')));
                      return [
                        header,
                        ...groupLines.map((line) => {
                          const zeroSell = flags.selling && (!line.selling_unit_price || String(line.selling_unit_price) === '0');
                          const draft = drafts[String(line.id)] || {};
                          const canEditDraft = detail?.status === 'draft';
                          const costEdit = canEditDraft && Boolean(flags.costsUpdate);
                          const sellEdit = canEditDraft && Boolean(flags.sellingUpdate);
                          const patch = (key: string, value: string) => {
                            setDirty(true);
                            setDrafts((current) => ({ ...current, [String(line.id)]: { ...current[String(line.id)], [key]: value } }));
                          };
                          return (
                            <tr key={String(line.id)} className={zeroSell ? 'bg-danger-container' : undefined}>
                              <td className="font-mono font-bold text-primary" dir="ltr">{line.item_code || '—'}</td>
                              <td className="quotes-desc">
                                <div className="flex flex-col">
                                  <span className="font-label text-label-sm font-semibold">{line.description}</span>
                                </div>
                              </td>
                              <td className="font-caption">{line.work_category || '—'}</td>
                              <td className="font-mono" dir="ltr">{qtyDisplay(line.quantity)}</td>
                              <td>{line.uom || '—'}</td>
                              {flags.costs ? (
                                <td>
                                  <MoneyCell value={draft.materialCost ?? qtyDisplay(line.material_cost)} disabled={!costEdit} onChange={(value) => patch('materialCost', value)} />
                                </td>
                              ) : null}
                              {flags.costs ? (
                                <td>
                                  <MoneyCell value={draft.laborCost ?? qtyDisplay(line.labor_cost)} disabled={!costEdit} onChange={(value) => patch('laborCost', value)} />
                                </td>
                              ) : null}
                              {flags.costs ? (
                                <td>
                                  <MoneyCell value={draft.otherCost ?? qtyDisplay(line.other_cost)} disabled={!costEdit} onChange={(value) => patch('otherCost', value)} />
                                </td>
                              ) : null}
                              {flags.costs ? <td className="quotes-num" dir="ltr">{egpDisplay(line.unit_cost, lang, { unit: false })}</td> : null}
                              {flags.costs ? <td className="quotes-num" dir="ltr">{egpDisplay(line.line_cost, lang, { unit: false })}</td> : null}
                              {flags.selling ? (
                                <td>
                                  <MoneyCell value={draft.sellingUnitPrice ?? qtyDisplay(line.selling_unit_price)} disabled={!sellEdit} onChange={(value) => patch('sellingUnitPrice', value)} />
                                </td>
                              ) : null}
                              {flags.selling ? (
                                <td className="quotes-num font-bold" dir="ltr">
                                  {zeroSell ? t('مطلوب', 'Required') : egpDisplay(line.line_sell, lang, { unit: false })}
                                </td>
                              ) : null}
                              {flags.selling ? (
                                <td>
                                  <MoneyCell value={draft.discountAmount ?? qtyDisplay(line.discount_amount)} disabled={!sellEdit} onChange={(value) => patch('discountAmount', value)} />
                                </td>
                              ) : null}
                              {flags.selling ? (
                                <td>
                                  <MoneyCell value={draft.taxAmount ?? qtyDisplay(line.tax_amount)} disabled={!sellEdit} onChange={(value) => patch('taxAmount', value)} />
                                </td>
                              ) : null}
                              {flags.profits ? (
                                <td className="quotes-num" dir="ltr">
                                  {egpDisplay(line.estimated_profit, lang, { unit: false })}
                                  <span className="text-on-surface-variant"> · {line.margin}%</span>
                                </td>
                              ) : null}
                              <td>
                                <input
                                  dir="ltr"
                                  value={draft.supplierQuoteRef ?? String(line.supplier_quote_ref || '')}
                                  disabled={!costEdit && !sellEdit}
                                  onChange={(event) => patch('supplierQuoteRef', event.target.value)}
                                />
                              </td>
                              <td>
                                <input
                                  value={draft.notes ?? String(line.notes || '')}
                                  disabled={!costEdit && !sellEdit}
                                  onChange={(event) => patch('notes', event.target.value)}
                                />
                              </td>
                            </tr>
                          );
                        }),
                        <tr key={`t-${category}`} className="bg-surface-subtle">
                          <td colSpan={5} className="font-label text-label-sm">{t('إجمالي الفئة', 'Category total')}</td>
                          {flags.costs ? <td colSpan={3} /> : null}
                          {flags.costs ? <td className="quotes-num" dir="ltr">{egpDisplay(groupCost, lang, { unit: false })}</td> : null}
                          {flags.selling ? <td /> : null}
                          {flags.selling ? <td className="quotes-num font-bold" dir="ltr">{egpDisplay(groupSell, lang, { unit: false })}</td> : null}
                          <td colSpan={4} />
                        </tr>,
                      ];
                    })}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}
        </>
      )}
    </div>
  );
}
