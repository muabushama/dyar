'use client';

import { useCallback, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { hrefForQuotesTab, parseAppLocation, type QuotesTab } from '@/lib/nav/routes';
import { Button, ComboboxField, Drawer, Page, SelectField, TextAreaField, TextField } from '@/components/ui';
import { useDyar } from '@/lib/dyar-context';
import type { ToastTone } from '@/components/ui';
import {
  createAddendum,
  createContract,
  createPricingRequest,
  createQuotation,
  quotesLookups,
} from '@/lib/quotes-api';
import { QUOTES_TABS, QuotesWorkflow, confirmDiscard, quotesDate, tFor } from './quotes/quotes-ui';
import { QuotesOverviewPanel } from './quotes/overview-panel';
import { QuotesResourcePanel } from './quotes/resource-panel';
import { QuotesPricingPanel } from './quotes/pricing-panel';
import { PricingRequestDetail } from './quotes/request-detail';
import { QuotationDetail } from './quotes/quote-detail';
import { ContractDetail } from './quotes/contract-detail';
import { AddendumDetail } from './quotes/addendum-detail';

type LookupItem = {
  value: string;
  label: string;
  hint?: string;
  customer?: string;
  project?: string;
  unit?: string;
  location?: string;
  handedOffAt?: string;
  revision?: string;
  boq?: string;
};

function recordIdOf(result: unknown): string | null {
  if (!result || typeof result !== 'object') return null;
  const id = (result as { id?: string }).id;
  return id ? String(id) : null;
}

export function QuotesShell() {
  const { lang, session, showToast } = useDyar();
  const pathname = usePathname() || '/quotes';
  const searchParams = useSearchParams();
  const router = useRouter();
  const location = parseAppLocation(pathname, searchParams.toString());
  const tab = location.quotesTab;
  const t = tFor(lang);
  const canPerm = useCallback((code: string) => Boolean(session?.permissions?.includes(code)), [session]);
  const toast = (msg: string, tone: ToastTone = 'success') => showToast(msg, tone);
  const [drawer, setDrawer] = useState<string | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [detailDirty, setDetailDirty] = useState(false);
  const [boqs, setBoqs] = useState<LookupItem[]>([]);
  const [staff, setStaff] = useState<LookupItem[]>([]);
  const [pricingVersions, setPricingVersions] = useState<LookupItem[]>([]);
  const [quotations, setQuotations] = useState<LookupItem[]>([]);
  const [contracts, setContracts] = useState<LookupItem[]>([]);
  const [mutationEpoch, setMutationEpoch] = useState(0);

  const go = (next: QuotesTab, recordId?: string | null) => {
    if (detailDirty && !confirmDiscard(true, t)) return;
    router.push(hrefForQuotesTab(next, recordId, { project: location.projectId }));
  };

  const drawerDirty = Boolean(drawer);
  const closeDrawer = () => {
    if (!confirmDiscard(drawerDirty, t)) return;
    setDrawer(null);
    setForm({});
  };

  const run = async (fn: () => Promise<unknown>, ok: string, after?: (result: unknown) => void) => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await fn();
      toast(ok);
      setDrawer(null);
      setForm({});
      setDetailDirty(false);
      setMutationEpoch((n) => n + 1);
      after?.(result);
    } catch (error) {
      toast(error instanceof Error ? error.message : t('تعذر الحفظ', 'Save failed'), 'danger');
    } finally {
      setBusy(false);
    }
  };

  const selectedBoq = boqs.find((item) => item.value === form.boqVersionId);
  const selectedPricing = pricingVersions.find((item) => item.value === form.pricingVersionId);
  const selectedQuote = quotations.find((item) => item.value === form.quoteId);
  const selectedContract = contracts.find((item) => item.value === form.contractId);

  return (
    <Page className="crm-workspace quotes-workspace crm-page crm-enter gap-0">
      <div className="border-b border-outline-variant bg-surface px-6">
        <nav className="flex items-center gap-6 overflow-x-auto" aria-label={t('أقسام عروض الأسعار والعقود', 'Quotations and contracts')}>
          {QUOTES_TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => go(item.id)}
              aria-current={tab === item.id ? 'page' : undefined}
              className={
                tab === item.id
                  ? 'whitespace-nowrap border-b-2 border-primary py-3 font-label text-label-md font-semibold text-primary'
                  : 'whitespace-nowrap border-b-2 border-transparent py-3 font-label text-label-md text-on-surface-variant hover:text-on-surface'
              }
            >
              {lang === 'ar' ? item.ar : item.en}
            </button>
          ))}
        </nav>
      </div>
      <div className="quotes-page">
        {tab === 'overview' ? (
          <QuotesOverviewPanel lang={lang} visible={tab === 'overview'} can={canPerm} onOpenTab={go} drawerDirty={drawerDirty || detailDirty} onToast={toast} />
        ) : null}
        {tab === 'requests' ? (
          <QuotesResourcePanel
            lang={lang}
            visible={tab === 'requests'}
            family="/api/quotes/requests"
            path="/api/quotes/requests"
            canRead={canPerm('pricing.read')}
            titleAr="طلبات التسعير الواردة"
            titleEn="Incoming pricing requests"
            subtitleAr="المقايسات المعتمدة فنياً والمحولة من المكتب الفني لإعداد التسعير التجاري."
            subtitleEn="Technically approved BOQs handed off for commercial pricing."
            recordId={tab === 'requests' ? location.recordId : null}
            onOpen={(id) => go('requests', id)}
            drawerDirty={drawerDirty || detailDirty}
            onToast={toast}
            mutationEpoch={mutationEpoch}
            columns={[
              { key: 'code', ar: 'مرجع الطلب', en: 'Request' },
              { key: 'customer_name', ar: 'العميل', en: 'Customer' },
              { key: 'project_code', ar: 'المشروع', en: 'Project' },
              { key: 'unit_name', ar: 'الوحدة', en: 'Unit' },
              { key: 'boq_code', ar: 'المقايسة', en: 'BOQ' },
              { key: 'boq_revision', ar: 'المراجعة', en: 'Rev' },
              { key: 'priority', ar: 'الأولوية', en: 'Priority' },
              { key: 'assignee', ar: 'المسعّر', en: 'Assignee' },
              { key: 'due_on', ar: 'الاستحقاق المستهدف', en: 'Target due' },
              { key: 'status', ar: 'الحالة', en: 'Status' },
              { key: 'actions', ar: 'الإجراءات', en: 'Actions' },
            ]}
            statusFilters={[
              { value: '', ar: 'الكل', en: 'All' },
              { value: 'pending', ar: 'جديد', en: 'New' },
              { value: 'in_progress', ar: 'قيد التسعير', en: 'In pricing' },
              { value: 'assigned', ar: 'مسند', en: 'Assigned' },
              { value: 'completed', ar: 'مكتمل', en: 'Completed' },
            ]}
            actions={
              canPerm('pricing.manage') ? (
                <Button
                  type="button"
                  onClick={() => {
                    setDrawer('create-request');
                    void quotesLookups('boqs').then((res) => setBoqs(res.items || []));
                    void quotesLookups('staff').then((res) => setStaff(res.items || []));
                  }}
                >
                  {t('طلب تسعير', 'Pricing request')}
                </Button>
              ) : null
            }
            detail={(row) =>
              row ? (
                <PricingRequestDetail
                  lang={lang}
                  row={row}
                  can={canPerm}
                  busy={busy}
                  onBusy={run}
                  onToast={toast}
                  onOpenPricing={(id) => go('pricing', id)}
                />
              ) : null
            }
          />
        ) : null}
        {tab === 'pricing' ? (
          <QuotesPricingPanel
            lang={lang}
            visible={tab === 'pricing'}
            can={canPerm}
            recordId={tab === 'pricing' ? location.recordId : null}
            onOpen={(id) => go('pricing', id)}
            onOpenQuotation={(id) => go('quotations', id)}
            drawerDirty={drawerDirty || detailDirty}
            onToast={toast}
          />
        ) : null}
        {tab === 'quotations' ? (
          <QuotesResourcePanel
            lang={lang}
            visible={tab === 'quotations'}
            family="/api/quotes/quotations"
            path="/api/quotes/quotations"
            canRead={canPerm('quotations.read')}
            titleAr="إدارة عروض الأسعار"
            titleEn="Quotations management"
            subtitleAr="متابعة دورة حياة عروض الأسعار من المسودة وحتى القبول أو التعديل."
            subtitleEn="Follow quotations from draft through acceptance or revision."
            recordId={tab === 'quotations' ? location.recordId : null}
            onOpen={(id) => go('quotations', id)}
            drawerDirty={drawerDirty || detailDirty}
            onToast={toast}
            mutationEpoch={mutationEpoch}
            columns={[
              { key: 'quote_code', ar: 'رقم العرض', en: 'Quote no.' },
              { key: 'customer_name', ar: 'العميل', en: 'Customer' },
              { key: 'project_code', ar: 'المشروع', en: 'Project' },
              { key: 'revision_no', ar: 'النسخة', en: 'Revision' },
              { key: 'valid_until', ar: 'تاريخ الصلاحية', en: 'Valid until' },
              { key: 'selling_total', ar: 'القيمة المعتمدة', en: 'Approved amount' },
              { key: 'status', ar: 'الحالة', en: 'Status' },
              { key: 'actions', ar: 'الإجراءات', en: 'Actions' },
            ]}
            statusFilters={[
              { value: '', ar: 'الكل', en: 'All' },
              { value: 'draft', ar: 'مسودة', en: 'Draft' },
              { value: 'pending_approval', ar: 'بانتظار الاعتماد الداخلي', en: 'Pending approval' },
              { value: 'approved', ar: 'معتمد', en: 'Approved' },
              { value: 'sent', ar: 'مرسل', en: 'Sent' },
              { value: 'negotiation', ar: 'قيد التفاوض', en: 'Negotiation' },
              { value: 'accepted', ar: 'مقبول', en: 'Accepted' },
              { value: 'rejected', ar: 'مرفوض', en: 'Rejected' },
              { value: 'expired', ar: 'منتهي الصلاحية', en: 'Expired' },
              { value: 'superseded', ar: 'مستبدل بنسخة أحدث', en: 'Superseded' },
            ]}
            actions={
              canPerm('quotations.manage') ? (
                <Button
                  type="button"
                  onClick={() => {
                    setDrawer('create-quote');
                    void quotesLookups('pricing_versions').then((res) => setPricingVersions(res.items || []));
                  }}
                >
                  {t('عرض سعر جديد', 'New quotation')}
                </Button>
              ) : null
            }
            detail={(row) =>
              row ? (
                <QuotationDetail
                  lang={lang}
                  row={row}
                  can={canPerm}
                  busy={busy}
                  onBusy={run}
                  onDirty={setDetailDirty}
                  onOpenContract={(id) => go('contracts', id)}
                />
              ) : null
            }
          />
        ) : null}
        {tab === 'contracts' ? (
          <QuotesResourcePanel
            lang={lang}
            visible={tab === 'contracts'}
            family="/api/quotes/contracts"
            path="/api/quotes/contracts"
            canRead={canPerm('contracts.read')}
            titleAr="العقود"
            titleEn="Contracts"
            subtitleAr="متابعة العقود من المسودة حتى التأكيد والتسليم التجاري للتنفيذ."
            subtitleEn="Track contracts from draft through commercial handoff."
            recordId={tab === 'contracts' ? location.recordId : null}
            onOpen={(id) => go('contracts', id)}
            drawerDirty={drawerDirty || detailDirty}
            onToast={toast}
            mutationEpoch={mutationEpoch}
            columns={[
              { key: 'code', ar: 'رقم العقد', en: 'Contract no.' },
              { key: 'customer_name', ar: 'المشروع والعميل', en: 'Project and customer' },
              { key: 'quote_code', ar: 'مرجع العرض', en: 'Quote ref' },
              { key: 'contractual_amount', ar: 'القيمة الأساسية', en: 'Base amount' },
              { key: 'status', ar: 'الحالة', en: 'Status' },
              { key: 'actions', ar: 'إجراءات', en: 'Actions' },
            ]}
            actions={
              canPerm('contracts.manage') ? (
                <Button
                  type="button"
                  onClick={() => {
                    setDrawer('create-contract');
                    void quotesLookups('quotations').then((res) => setQuotations(res.items || []));
                  }}
                >
                  {t('تجهيز عقد', 'Prepare contract')}
                </Button>
              ) : null
            }
            detail={(row) =>
              row ? (
                <ContractDetail
                  lang={lang}
                  row={row}
                  can={canPerm}
                  busy={busy}
                  onBusy={run}
                  onDirty={setDetailDirty}
                  onOpenAddendum={(id) => go('addenda', id)}
                />
              ) : null
            }
          />
        ) : null}
        {tab === 'addenda' ? (
          <QuotesResourcePanel
            lang={lang}
            visible={tab === 'addenda'}
            family="/api/quotes/addenda"
            path="/api/quotes/addenda"
            canRead={canPerm('contracts.read')}
            titleAr="الملاحق والدفعات"
            titleEn="Addenda & payments"
            recordId={tab === 'addenda' ? location.recordId : null}
            onOpen={(id) => go('addenda', id)}
            drawerDirty={drawerDirty || detailDirty}
            onToast={toast}
            mutationEpoch={mutationEpoch}
            columns={[
              { key: 'addendum_no', ar: 'رقم الملحق', en: 'No.' },
              { key: 'customer_name', ar: 'العميل والمشروع', en: 'Customer / project' },
              { key: 'additions', ar: 'الإضافات', en: 'Additions' },
              { key: 'deductions', ar: 'الخصومات', en: 'Deductions' },
              { key: 'net_change', ar: 'صافي التعديل', en: 'Net change' },
              { key: 'revised_amount', ar: 'قيمة العقد المعدلة', en: 'Revised contract' },
              { key: 'status', ar: 'الحالة', en: 'Status' },
              { key: 'actions', ar: 'إجراء', en: 'Action' },
            ]}
            actions={
              canPerm('contracts.manage') ? (
                <Button
                  type="button"
                  onClick={() => {
                    setDrawer('create-addendum');
                    void quotesLookups('contracts').then((res) => setContracts(res.items || []));
                  }}
                >
                  {t('ملحق جديد', 'New addendum')}
                </Button>
              ) : null
            }
            detail={(row) =>
              row ? <AddendumDetail lang={lang} row={row} can={canPerm} busy={busy} onBusy={run} onDirty={setDetailDirty} /> : null
            }
          />
        ) : null}
      </div>

      <Drawer open={drawer === 'create-request'} onClose={closeDrawer} title={t('طلب تسعير جديد', 'New pricing request')}>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!form.boqVersionId) {
              toast(t('اختر مقايسة معتمدة', 'Select an approved BOQ'), 'danger');
              return;
            }
            const notes = [form.instructions, form.notes].filter(Boolean).join('\n\n');
            void run(
              () =>
                createPricingRequest({
                  boqVersionId: form.boqVersionId,
                  assignedUserId: form.assignedUserId || undefined,
                  dueOn: form.dueOn || undefined,
                  priority: form.priority || 'normal',
                  notes,
                }),
              t('تم إنشاء طلب التسعير', 'Pricing request created'),
              (result) => {
                const id = recordIdOf(result);
                if (id) go('requests', id);
              }
            );
          }}
        >
          <QuotesWorkflow
            lang={lang}
            currentId="request"
            nextAction={t('إنشاء الطلب ثم إسناد المسعّر وبدء مسودة التسعير', 'Create the request, assign a pricer, then start a pricing draft')}
          />
          <ComboboxField
            required
            label={t('المقايسة المعتمدة', 'Approved BOQ')}
            value={form.boqVersionId || ''}
            onChange={(value) => setForm({ ...form, boqVersionId: value })}
            options={boqs}
            searchPlaceholder={t('بحث عن مقايسة', 'Search BOQ')}
            onSearch={(q) => void quotesLookups('boqs', q).then((res) => setBoqs(res.items || []))}
          />
          <div className="quotes-form-grid">
            <TextField label={t('العميل', 'Customer')} value={selectedBoq?.customer || ''} readOnly />
            <TextField label={t('المشروع', 'Project')} value={selectedBoq?.project || ''} readOnly dir="ltr" />
            <TextField label={t('الوحدة', 'Unit')} value={selectedBoq?.unit || ''} readOnly />
            <TextField label={t('موقع المشروع', 'Project location')} value={selectedBoq?.location || ''} readOnly />
            <TextField label={t('مراجعة المقايسة', 'BOQ revision')} value={selectedBoq?.revision || ''} readOnly dir="ltr" />
            <TextField label={t('تاريخ الاعتماد الفني', 'Technical approval')} value={quotesDate(selectedBoq?.handedOffAt, lang)} readOnly />
          </div>
          {canPerm('pricing.manage') ? (
            <ComboboxField
              label={t('الموظف المسؤول', 'Responsible employee')}
              value={form.assignedUserId || ''}
              onChange={(value) => setForm({ ...form, assignedUserId: value })}
              options={staff}
              searchPlaceholder={t('بحث عن موظف', 'Search staff')}
              onSearch={(q) => void quotesLookups('staff', q).then((res) => setStaff(res.items || []))}
            />
          ) : null}
          <div className="quotes-form-grid">
            <SelectField
              label={t('الأولوية', 'Priority')}
              value={form.priority || 'normal'}
              onChange={(e) => setForm({ ...form, priority: e.target.value })}
              options={[
                { value: 'low', label: t('منخفضة', 'Low') },
                { value: 'normal', label: t('عادية', 'Normal') },
                { value: 'high', label: t('مرتفعة', 'High') },
                { value: 'urgent', label: t('عاجلة', 'Urgent') },
              ]}
            />
            <TextField type="date" label={t('تاريخ التسليم المطلوب', 'Requested delivery date')} value={form.dueOn || ''} onChange={(e) => setForm({ ...form, dueOn: e.target.value })} />
          </div>
          <TextAreaField label={t('تعليمات التسعير', 'Pricing instructions')} value={form.instructions || ''} onChange={(e) => setForm({ ...form, instructions: e.target.value })} />
          <TextAreaField label={t('ملاحظات', 'Notes')} value={form.notes || ''} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          <p className="font-caption text-caption text-on-surface-variant">
            {t('الرسومات والمرفقات تُعرض من سجل المشروع بعد إنشاء الطلب.', 'Drawings and attachments appear from the project record after the request is created.')}
          </p>
          <Button type="submit" disabled={busy || !form.boqVersionId}>{busy ? t('جاري الحفظ…', 'Saving…') : t('إنشاء الطلب وفتحه', 'Create and open')}</Button>
        </form>
      </Drawer>

      <Drawer open={drawer === 'create-quote'} onClose={closeDrawer} title={t('إنشاء عرض سعر', 'Create quotation')}>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!form.pricingVersionId) {
              toast(t('اختر نسخة تسعير معتمدة', 'Select an approved pricing version'), 'danger');
              return;
            }
            void run(
              () => createQuotation({ pricingVersionId: form.pricingVersionId, validUntil: form.validUntil || undefined }),
              t('تم إنشاء عرض السعر', 'Quotation created'),
              (result) => {
                const id = recordIdOf(result);
                if (id) go('quotations', id);
              }
            );
          }}
        >
          <QuotesWorkflow lang={lang} currentId="quote_draft" nextAction={t('اختيار تسعير معتمد ثم فتح محرر العرض', 'Choose approved pricing, then open the quotation editor')} />
          <ComboboxField
            required
            label={t('نسخة التسعير المعتمدة', 'Approved pricing version')}
            value={form.pricingVersionId || ''}
            onChange={(value) => setForm({ ...form, pricingVersionId: value })}
            options={pricingVersions}
            searchPlaceholder={t('بحث عن تسعير معتمد', 'Search approved pricing')}
            onSearch={(q) => void quotesLookups('pricing_versions', q).then((res) => setPricingVersions(res.items || []))}
          />
          <div className="quotes-form-grid">
            <TextField label={t('العميل', 'Customer')} value={selectedPricing?.customer || ''} readOnly />
            <TextField label={t('المشروع', 'Project')} value={selectedPricing?.project || ''} readOnly dir="ltr" />
            <TextField label={t('المقايسة', 'BOQ')} value={selectedPricing?.boq || ''} readOnly dir="ltr" />
            <TextField type="date" label={t('صلاحية العرض', 'Validity / expiry')} value={form.validUntil || ''} onChange={(e) => setForm({ ...form, validUntil: e.target.value })} />
          </div>
          <Button type="submit" disabled={busy || !form.pricingVersionId}>{busy ? t('جاري الإنشاء…', 'Creating…') : t('إنشاء العرض وفتحه', 'Create and open')}</Button>
        </form>
      </Drawer>

      <Drawer open={drawer === 'create-contract'} onClose={closeDrawer} title={t('تجهيز عقد', 'Prepare contract')}>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!form.quoteId) {
              toast(t('اختر عرضاً مقبولاً من العميل', 'Select a customer-accepted quotation'), 'danger');
              return;
            }
            void run(
              () => createContract(form.quoteId),
              t('تم تجهيز العقد', 'Contract prepared'),
              (result) => {
                const id = recordIdOf(result);
                if (id) go('contracts', id);
              }
            );
          }}
        >
          <QuotesWorkflow lang={lang} currentId="contract_prep" nextAction={t('اختيار عرض مقبول ثم استكمال شروط العقد وجدول الدفعات', 'Select an accepted quotation, then complete terms and payment stages')} />
          <ComboboxField
            required
            label={t('عرض السعر المقبول', 'Accepted quotation')}
            value={form.quoteId || ''}
            onChange={(value) => setForm({ ...form, quoteId: value })}
            options={quotations}
            searchPlaceholder={t('بحث عن عرض مقبول', 'Search accepted quotations')}
            onSearch={(q) => void quotesLookups('quotations', q).then((res) => setQuotations(res.items || []))}
          />
          <div className="quotes-form-grid">
            <TextField label={t('العميل', 'Customer')} value={selectedQuote?.customer || ''} readOnly />
            <TextField label={t('المشروع', 'Project')} value={selectedQuote?.project || ''} readOnly dir="ltr" />
          </div>
          <Button type="submit" disabled={busy || !form.quoteId}>{busy ? t('جاري التجهيز…', 'Preparing…') : t('تجهيز العقد وفتحه', 'Prepare and open')}</Button>
        </form>
      </Drawer>

      <Drawer open={drawer === 'create-addendum'} onClose={closeDrawer} title={t('ملحق عقد', 'Contract addendum')}>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!form.contractId || !form.reason?.trim()) {
              toast(t('العقد وسبب التعديل مطلوبان', 'Contract and modification reason are required'), 'danger');
              return;
            }
            void run(
              () =>
                createAddendum({
                  contractId: form.contractId,
                  reason: form.reason,
                  customerRequestText: form.customerRequestText || '',
                }),
              t('تم إنشاء الملحق', 'Addendum created'),
              (result) => {
                const id = recordIdOf(result);
                if (id) go('addenda', id);
              }
            );
          }}
        >
          <QuotesWorkflow lang={lang} currentId="planning" nextAction={t('إنشاء الملحق ثم إدخال بنود الإضافة أو التخفيض', 'Create the addendum, then enter added or reduced items')} />
          <ComboboxField
            required
            label={t('العقد المؤكد', 'Confirmed contract')}
            value={form.contractId || ''}
            onChange={(value) => setForm({ ...form, contractId: value })}
            options={contracts}
            searchPlaceholder={t('بحث عن عقد', 'Search contract')}
            onSearch={(q) => void quotesLookups('contracts', q).then((res) => setContracts(res.items || []))}
          />
          <div className="quotes-form-grid">
            <TextField label={t('العميل', 'Customer')} value={selectedContract?.customer || ''} readOnly />
            <TextField label={t('المشروع', 'Project')} value={selectedContract?.project || ''} readOnly dir="ltr" />
            <TextField label={t('الوحدة', 'Unit')} value={selectedContract?.unit || ''} readOnly />
          </div>
          <TextAreaField required label={t('طلب تغيير العميل', 'Customer change request')} value={form.customerRequestText || ''} onChange={(e) => setForm({ ...form, customerRequestText: e.target.value })} />
          <TextAreaField required label={t('سبب التعديل', 'Reason for modification')} value={form.reason || ''} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
          <Button type="submit" disabled={busy || !form.contractId || !form.reason}>{busy ? t('جاري الإنشاء…', 'Creating…') : t('إنشاء الملحق وفتحه', 'Create and open')}</Button>
        </form>
      </Drawer>
    </Page>
  );
}
