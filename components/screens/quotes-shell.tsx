'use client';

import { useCallback, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { hrefForQuotesTab, parseAppLocation, type QuotesTab } from '@/lib/nav/routes';
import { Button, ComboboxField, Drawer, Page, TextAreaField, TextField } from '@/components/ui';
import { useDyar } from '@/lib/dyar-context';
import type { ToastTone } from '@/components/ui';
import { createAddendum, createPricingRequest, quotesLookups } from '@/lib/quotes-api';
import { QUOTES_TABS, confirmDiscard, tFor } from './quotes/quotes-ui';
import { QuotesOverviewPanel } from './quotes/overview-panel';
import { QuotesResourcePanel } from './quotes/resource-panel';
import { QuotesPricingPanel } from './quotes/pricing-panel';
import { PricingRequestDetail } from './quotes/request-detail';
import { QuotationDetail } from './quotes/quote-detail';
import { ContractDetail } from './quotes/contract-detail';
import { AddendumDetail } from './quotes/addendum-detail';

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
  const [boqs, setBoqs] = useState<Array<{ value: string; label: string; hint?: string }>>([]);
  const [contracts, setContracts] = useState<Array<{ value: string; label: string; hint?: string }>>([]);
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

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast(ok);
      setDrawer(null);
      setForm({});
      setDetailDirty(false);
      setMutationEpoch((n) => n + 1);
    } catch (error) {
      toast(error instanceof Error ? error.message : t('تعذر الحفظ', 'Save failed'), 'danger');
    } finally {
      setBusy(false);
    }
  };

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
              detail={(row) =>
                row ? <QuotationDetail lang={lang} row={row} can={canPerm} busy={busy} onBusy={run} onDirty={setDetailDirty} /> : null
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
              detail={(row) =>
                row ? <ContractDetail lang={lang} row={row} can={canPerm} busy={busy} onBusy={run} onDirty={setDetailDirty} /> : null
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

      <Drawer open={drawer === 'create-request'} onClose={closeDrawer} title={t('طلب تسعير', 'Pricing request')}>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => createPricingRequest({ boqVersionId: form.boqVersionId, notes: form.notes, dueOn: form.dueOn }), t('تم إنشاء الطلب', 'Request created'));
          }}
        >
          <ComboboxField
            label={t('المقايسة المعتمدة', 'Approved BOQ')}
            value={form.boqVersionId || ''}
            onChange={(value) => setForm({ ...form, boqVersionId: value })}
            options={boqs}
            searchPlaceholder={t('بحث عن مقايسة', 'Search BOQ')}
            onSearch={(q) => void quotesLookups('boqs', q).then((res) => setBoqs(res.items || []))}
          />
          <TextField type="date" label={t('الاستحقاق', 'Due')} value={form.dueOn || ''} onChange={(e) => setForm({ ...form, dueOn: e.target.value })} />
          <TextAreaField label={t('ملاحظات', 'Notes')} value={form.notes || ''} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          <Button type="submit" disabled={busy}>{t('حفظ', 'Save')}</Button>
        </form>
      </Drawer>
      <Drawer open={drawer === 'create-addendum'} onClose={closeDrawer} title={t('ملحق عقد', 'Contract addendum')}>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => createAddendum({ contractId: form.contractId, reason: form.reason }), t('تم إنشاء الملحق', 'Addendum created'));
          }}
        >
          <ComboboxField
            label={t('العقد', 'Contract')}
            value={form.contractId || ''}
            onChange={(value) => setForm({ ...form, contractId: value })}
            options={contracts}
            searchPlaceholder={t('بحث عن عقد', 'Search contract')}
            onSearch={(q) => void quotesLookups('contracts', q).then((res) => setContracts(res.items || []))}
          />
          <TextAreaField label={t('السبب', 'Reason')} value={form.reason || ''} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
          <Button type="submit" disabled={busy}>{t('حفظ', 'Save')}</Button>
        </form>
      </Drawer>
    </Page>
  );
}

