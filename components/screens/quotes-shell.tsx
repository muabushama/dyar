'use client';

import { useCallback, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { hrefForQuotesTab, parseAppLocation, type QuotesTab } from '@/lib/nav/routes';
import { Button, Drawer, Page, TextAreaField, TextField } from '@/components/ui';
import { useDyar } from '@/lib/dyar-context';
import type { ToastTone } from '@/components/ui';
import {
  approveAddendum,
  approveContract,
  approvePricingVersion,
  approveQuotation,
  assignPricingRequest,
  confirmContract,
  createAddendum,
  createContract,
  createPricingRequest,
  createPricingVersion,
  createQuotation,
  getPricingVersion,
  patchQuotation,
  recordQuoteDecision,
  savePaymentStages,
  savePricingLines,
  sendQuotation,
  submitContract,
  submitPricingVersion,
  submitQuotation,
} from '@/lib/quotes-api';
import { QUOTES_TABS, confirmDiscard, tFor } from './quotes/quotes-ui';
import { QuotesOverviewPanel } from './quotes/overview-panel';
import { QuotesResourcePanel } from './quotes/resource-panel';
import { QuotesPricingPanel } from './quotes/pricing-panel';

export function QuotesShell() {
  const { lang, session, showToast } = useDyar();
  const pathname = usePathname() || '/quotes';
  const searchParams = useSearchParams();
  const router = useRouter();
  const location = parseAppLocation(pathname, searchParams.toString());
  const tab = location.quotesTab;
  const t = tFor(lang);
  const can = useCallback((code: string) => Boolean(session?.isRoot || session?.permissions.includes(code)), [session]);
  const toast = (msg: string, tone: ToastTone = 'success') => showToast(msg, tone);

  const go = (next: QuotesTab, recordId?: string | null) => {
    router.push(hrefForQuotesTab(next, recordId, { project: location.projectId }));
  };


  const [drawer, setDrawer] = useState<string | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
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
        {(
          <div hidden={tab !== 'overview'}>
            <QuotesOverviewPanel lang={lang} visible={tab === 'overview'} can={can} onOpenTab={go} drawerDirty={drawerDirty} onToast={toast} />
          </div>
        )}
        {(
          <div hidden={tab !== 'requests'}>
            <QuotesResourcePanel
              lang={lang}
              visible={tab === 'requests'}
              family="/api/quotes/requests"
              path="/api/quotes/requests"
              canRead={can('pricing.read')}
              titleAr="طلبات التسعير"
              titleEn="Pricing Requests"
              recordId={tab === 'requests' ? location.recordId : null}
              onOpen={(id) => go('requests', id)}
              drawerDirty={drawerDirty}
              onToast={toast}
              columns={[
                { key: 'code', ar: 'مرجع الطلب', en: 'Request' },
                { key: 'customer_name', ar: 'العميل', en: 'Customer' },
                { key: 'project_code', ar: 'المشروع', en: 'Project' },
                { key: 'unit_name', ar: 'الوحدة', en: 'Unit' },
                { key: 'boq_code', ar: 'المقايسة', en: 'BOQ' },
                { key: 'boq_revision', ar: 'المراجعة', en: 'Rev' },
                { key: 'priority', ar: 'الأولوية', en: 'Priority' },
                { key: 'assignee', ar: 'المسعّر', en: 'Assignee' },
                { key: 'due_on', ar: 'الاستحقاق', en: 'Due' },
                { key: 'status', ar: 'الحالة', en: 'Status' },
              ]}
              statusFilters={[
                { value: '', ar: 'الكل', en: 'All' },
                { value: 'pending', ar: 'جديد', en: 'New' },
                { value: 'in_progress', ar: 'قيد التسعير', en: 'In pricing' },
                { value: 'assigned', ar: 'مسند', en: 'Assigned' },
                { value: 'completed', ar: 'مكتمل', en: 'Completed' },
              ]}
              actions={
                can('pricing.manage') ? (
                  <Button type="button" onClick={() => setDrawer('create-request')}>
                    {t('طلب تسعير', 'Pricing request')}
                  </Button>
                ) : null
              }
              detail={(row) =>
                row ? (
                  <div className="flex flex-col gap-3">
                    <p className="font-mono" dir="ltr">{String(row.code)}</p>
                    <p>{String(row.customer_name || '')}</p>
                    {can('pricing.manage') ? (
                      <>
                        <Button disabled={busy} onClick={() => run(() => createPricingVersion(String(row.id)), t('تم إنشاء نسخة تسعير', 'Pricing version created'))}>
                          {t('بدء التسعير', 'Start pricing')}
                        </Button>
                        <Button
                          variant="outline"
                          disabled={busy}
                          onClick={() => {
                            const assignedUserId = window.prompt(t('معرّف الموظف', 'Employee user id'));
                            if (!assignedUserId) return;
                            void run(() => assignPricingRequest(String(row.id), assignedUserId), t('تم الإسناد', 'Assigned'));
                          }}
                        >
                          {t('إسناد', 'Assign')}
                        </Button>
                      </>
                    ) : null}
                  </div>
                ) : null
              }
            />
          </div>
        )}
        {(
          <div hidden={tab !== 'pricing'}>
            <QuotesPricingPanel
              lang={lang}
              visible={tab === 'pricing'}
              can={can}
              recordId={tab === 'pricing' ? location.recordId : null}
              onOpen={(id) => go('pricing', id)}
              drawerDirty={drawerDirty}
              onToast={toast}
            />
          </div>
        )}
        {(
          <div hidden={tab !== 'quotations'}>
            <QuotesResourcePanel
              lang={lang}
              visible={tab === 'quotations'}
              family="/api/quotes/quotations"
              path="/api/quotes/quotations"
              canRead={can('quotations.read')}
              titleAr="عروض الأسعار"
              titleEn="Quotations"
              recordId={tab === 'quotations' ? location.recordId : null}
              onOpen={(id) => go('quotations', id)}
              drawerDirty={drawerDirty}
              onToast={toast}
              columns={[
                { key: 'quote_code', ar: 'الرمز', en: 'Code' },
                { key: 'status', ar: 'الحالة', en: 'Status' },
                { key: 'customer_name', ar: 'العميل', en: 'Customer' },
                { key: 'selling_total', ar: 'القيمة', en: 'Amount' },
                { key: 'valid_until', ar: 'الصلاحية', en: 'Valid until' },
              ]}
              statusFilters={[
                { value: '', ar: 'الكل', en: 'All' },
                { value: 'draft', ar: 'مسودة', en: 'Draft' },
                { value: 'approved', ar: 'معتمد', en: 'Approved' },
                { value: 'sent', ar: 'مُرسل', en: 'Sent' },
                { value: 'accepted', ar: 'مقبول', en: 'Accepted' },
              ]}
              detail={(row) =>
                row ? (
                  <div className="flex flex-col gap-2">
                    <p className="font-mono" dir="ltr">{String(row.quote_code)}</p>
                    <p>{String(row.status)}</p>
                    {can('quotations.manage') ? (
                      <>
                        <Button disabled={busy} onClick={() => run(() => submitQuotation(String(row.id)), t('أُرسل للاعتماد', 'Submitted'))}>
                          {t('إرسال للاعتماد', 'Submit for approval')}
                        </Button>
                        {can('quotations.approve') ? (
                          <Button disabled={busy} onClick={() => run(() => approveQuotation(String(row.id)), t('تم الاعتماد', 'Approved'))}>
                            {t('اعتماد', 'Approve')}
                          </Button>
                        ) : null}
                        {can('quotations.send') ? (
                          <Button disabled={busy} onClick={() => run(() => sendQuotation(String(row.id)), t('تم الإرسال', 'Sent'))}>
                            {t('إرسال للعميل', 'Send to customer')}
                          </Button>
                        ) : null}
                        <Button
                          variant="outline"
                          disabled={busy}
                          onClick={() =>
                            run(
                              () => recordQuoteDecision(String(row.id), { decision: 'accepted', summary: t('قبول العميل', 'Customer accepted') }),
                              t('سُجّل القبول', 'Acceptance recorded')
                            )
                          }
                        >
                          {t('تسجيل قبول', 'Record acceptance')}
                        </Button>
                        <Button variant="outline" disabled={busy} onClick={() => run(() => createContract(String(row.id)), t('تم تجهيز العقد', 'Contract prepared'))}>
                          {t('إنشاء عقد', 'Create contract')}
                        </Button>
                        <a className="font-label text-label-sm text-primary" href={`/api/quotes/quotations/${encodeURIComponent(String(row.id))}/pdf`}>
                          {t('تنزيل PDF', 'Download PDF')}
                        </a>
                      </>
                    ) : null}
                  </div>
                ) : null
              }
            />
          </div>
        )}
        {(
          <div hidden={tab !== 'contracts'}>
            <QuotesResourcePanel
              lang={lang}
              visible={tab === 'contracts'}
              family="/api/quotes/contracts"
              path="/api/quotes/contracts"
              canRead={can('contracts.read')}
              titleAr="العقود"
              titleEn="Contracts"
              recordId={tab === 'contracts' ? location.recordId : null}
              onOpen={(id) => go('contracts', id)}
              drawerDirty={drawerDirty}
              onToast={toast}
              columns={[
                { key: 'code', ar: 'الرمز', en: 'Code' },
                { key: 'status', ar: 'الحالة', en: 'Status' },
                { key: 'customer_name', ar: 'العميل', en: 'Customer' },
                { key: 'contractual_amount', ar: 'القيمة', en: 'Amount' },
              ]}
              detail={(row) =>
                row ? (
                  <div className="flex flex-col gap-2">
                    <p className="font-mono" dir="ltr">{String(row.code)}</p>
                    <p>{String(row.status)}</p>
                    {Array.isArray(row.paymentStages)
                      ? (row.paymentStages as Array<Record<string, string>>).map((stage) => (
                          <div key={String(stage.id)} className="rounded border border-outline-variant p-2 font-caption text-caption">
                            {stage.name} ·{' '}
                            <span className="quotes-unverified">
                              {stage.payment_status === 'unavailable'
                                ? t('غير متاح', 'unavailable')
                                : stage.payment_status === 'recorded'
                                  ? t('مسجّل', 'recorded')
                                  : t('غير موثّق', 'unverified')}
                            </span>
                          </div>
                        ))
                      : null}
                    {can('contracts.manage') ? (
                      <Button disabled={busy} onClick={() => run(() => submitContract(String(row.id)), t('أُرسل للاعتماد', 'Submitted'))}>
                        {t('إرسال للاعتماد', 'Submit')}
                      </Button>
                    ) : null}
                    {can('contracts.approve') ? (
                      <>
                        <Button disabled={busy} onClick={() => run(() => approveContract(String(row.id)), t('تم الاعتماد', 'Approved'))}>
                          {t('اعتماد', 'Approve')}
                        </Button>
                        <Button disabled={busy} onClick={() => run(() => confirmContract(String(row.id)), t('تم تأكيد العقد', 'Contract confirmed'))}>
                          {t('تأكيد العقد', 'Confirm contract')}
                        </Button>
                      </>
                    ) : null}
                  </div>
                ) : null
              }
            />
          </div>
        )}
        {(
          <div hidden={tab !== 'addenda'}>
            <QuotesResourcePanel
              lang={lang}
              visible={tab === 'addenda'}
              family="/api/quotes/addenda"
              path="/api/quotes/addenda"
              canRead={can('contracts.read')}
              titleAr="الملاحق والدفعات"
              titleEn="Addenda & payments"
              recordId={tab === 'addenda' ? location.recordId : null}
              onOpen={(id) => go('addenda', id)}
              drawerDirty={drawerDirty}
              onToast={toast}
              columns={[
                { key: 'addendum_no', ar: 'رقم الملحق', en: 'No.' },
                { key: 'status', ar: 'الحالة', en: 'Status' },
                { key: 'contract_code', ar: 'العقد', en: 'Contract' },
                { key: 'selling_amount', ar: 'القيمة', en: 'Amount' },
              ]}
              actions={
                can('contracts.manage') ? (
                  <Button type="button" onClick={() => setDrawer('create-addendum')}>
                    {t('ملحق جديد', 'New addendum')}
                  </Button>
                ) : null
              }
              detail={(row) =>
                row ? (
                  <div className="flex flex-col gap-2">
                    <p>{String(row.reason || '')}</p>
                    {can('contracts.approve') ? (
                      <Button disabled={busy} onClick={() => run(() => approveAddendum(String(row.id)), t('تم اعتماد الملحق', 'Addendum approved'))}>
                        {t('اعتماد الملحق', 'Approve addendum')}
                      </Button>
                    ) : null}
                  </div>
                ) : null
              }
            />
          </div>
        )}
      </div>

      <Drawer open={drawer === 'create-request'} onClose={closeDrawer} title={t('طلب تسعير', 'Pricing request')}>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => createPricingRequest({ boqVersionId: form.boqVersionId, notes: form.notes, dueOn: form.dueOn }), t('تم إنشاء الطلب', 'Request created'));
          }}
        >
          <TextField label={t('معرّف المقايسة', 'BOQ id')} value={form.boqVersionId || ''} onChange={(e) => setForm({ ...form, boqVersionId: e.target.value })} />
          <TextField label={t('الاستحقاق', 'Due')} value={form.dueOn || ''} onChange={(e) => setForm({ ...form, dueOn: e.target.value })} />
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
          <TextField label={t('معرّف العقد', 'Contract id')} value={form.contractId || ''} onChange={(e) => setForm({ ...form, contractId: e.target.value })} />
          <TextAreaField label={t('السبب', 'Reason')} value={form.reason || ''} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
          <Button type="submit" disabled={busy}>{t('حفظ', 'Save')}</Button>
        </form>
      </Drawer>
    </Page>
  );
}

void getPricingVersion;
void savePricingLines;
void submitPricingVersion;
void approvePricingVersion;
void createQuotation;
void patchQuotation;
void savePaymentStages;
