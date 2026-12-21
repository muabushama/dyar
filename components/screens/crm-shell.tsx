'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { dyarRequest } from '@/lib/dyar-api';
import { useDyar } from '@/lib/dyar-context';

type Tab = 'dashboard' | 'customers' | 'leads' | 'calendar' | 'campaigns' | 'analytics' | 'profile';

interface PageResult<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

function StateBox({
  loading,
  error,
  empty,
  emptyText,
  children,
}: {
  loading: boolean;
  error: string | null;
  empty?: boolean;
  emptyText: string;
  children: React.ReactNode;
}) {
  if (loading) return <p className="font-body text-body-sm text-on-surface-variant">…</p>;
  if (error) return <p className="font-body text-body-sm text-error">{error}</p>;
  if (empty) return <p className="font-body text-body-sm text-on-surface-variant">{emptyText}</p>;
  return <>{children}</>;
}

export function CrmShell() {
  const { lang, session, showToast } = useDyar();
  const can = useCallback((code: string) => Boolean(session?.permissions.includes(code)), [session]);
  const [tab, setTab] = useState<Tab>('dashboard');
  const [q, setQ] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [metrics, setMetrics] = useState<Record<string, unknown> | null>(null);
  const [customers, setCustomers] = useState<PageResult<Record<string, unknown>> | null>(null);
  const [leads, setLeads] = useState<PageResult<Record<string, unknown>> | null>(null);
  const [campaigns, setCampaigns] = useState<PageResult<Record<string, unknown>> | null>(null);
  const [followUps, setFollowUps] = useState<PageResult<Record<string, unknown>> | null>(null);
  const [profileId, setProfileId] = useState<string | null>(null);
  const [profile, setProfile] = useState<Record<string, unknown> | null>(null);
  const [lookups, setLookups] = useState<Array<{ category: string; code: string; arName: string; enName: string }>>([]);
  const [form, setForm] = useState({ fullName: '', phone: '', source: 'direct', address: '', unitType: '', area: '120' });

  const t = useCallback((ar: string, en: string) => (lang === 'ar' ? ar : en), [lang]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const tasks: Array<Promise<void>> = [];
      if (can('crm.analytics.read') && (tab === 'dashboard' || tab === 'analytics')) {
        tasks.push(
          dyarRequest<Record<string, unknown>>('/api/crm/analytics').then((data) => {
            setMetrics(data);
          })
        );
      }
      if (can('customers.read') && (tab === 'customers' || tab === 'dashboard')) {
        tasks.push(
          dyarRequest<PageResult<Record<string, unknown>>>(`/api/crm/customers?q=${encodeURIComponent(q)}`).then(setCustomers)
        );
      }
      if (can('leads.read') && (tab === 'leads' || tab === 'dashboard')) {
        tasks.push(dyarRequest<PageResult<Record<string, unknown>>>(`/api/crm/leads?q=${encodeURIComponent(q)}`).then(setLeads));
      }
      if (can('advertising.read') && tab === 'campaigns') {
        tasks.push(
          dyarRequest<PageResult<Record<string, unknown>>>(`/api/crm/campaigns?q=${encodeURIComponent(q)}`).then(setCampaigns)
        );
      }
      if (can('leads.follow_up') && tab === 'calendar') {
        tasks.push(dyarRequest<PageResult<Record<string, unknown>>>('/api/crm/follow-ups').then(setFollowUps));
      }
      if (can('customers.read')) {
        tasks.push(
          dyarRequest<{ items: Array<{ category: string; code: string; arName: string; enName: string }> }>('/api/crm/lookups').then(
            (data) => setLookups(data.items)
          )
        );
      }
      await Promise.all(tasks);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('تعذر التحميل', 'Unable to load'));
    } finally {
      setLoading(false);
    }
  }, [can, q, t, tab]);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const tasks: Array<Promise<void>> = [];
        if (can('crm.analytics.read') && (tab === 'dashboard' || tab === 'analytics')) {
          tasks.push(
            dyarRequest<Record<string, unknown>>('/api/crm/analytics').then((data) => {
              if (!cancelled) setMetrics(data);
            })
          );
        }
        if (can('customers.read') && (tab === 'customers' || tab === 'dashboard')) {
          tasks.push(
            dyarRequest<PageResult<Record<string, unknown>>>(`/api/crm/customers?q=${encodeURIComponent(q)}`).then((data) => {
              if (!cancelled) setCustomers(data);
            })
          );
        }
        if (can('leads.read') && (tab === 'leads' || tab === 'dashboard')) {
          tasks.push(
            dyarRequest<PageResult<Record<string, unknown>>>(`/api/crm/leads?q=${encodeURIComponent(q)}`).then((data) => {
              if (!cancelled) setLeads(data);
            })
          );
        }
        if (can('advertising.read') && tab === 'campaigns') {
          tasks.push(
            dyarRequest<PageResult<Record<string, unknown>>>(`/api/crm/campaigns?q=${encodeURIComponent(q)}`).then((data) => {
              if (!cancelled) setCampaigns(data);
            })
          );
        }
        if (can('leads.follow_up') && tab === 'calendar') {
          tasks.push(
            dyarRequest<PageResult<Record<string, unknown>>>('/api/crm/follow-ups').then((data) => {
              if (!cancelled) setFollowUps(data);
            })
          );
        }
        if (can('customers.read')) {
          tasks.push(
            dyarRequest<{ items: Array<{ category: string; code: string; arName: string; enName: string }> }>('/api/crm/lookups').then(
              (data) => {
                if (!cancelled) setLookups(data.items);
              }
            )
          );
        }
        await Promise.all(tasks);
        if (!cancelled) {
          setError(null);
          setLoading(false);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : t('تعذر التحميل', 'Unable to load'));
          setLoading(false);
        }
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [can, q, t, tab]);

  const openProfile = async (id: string) => {
    setProfileId(id);
    setTab('profile');
    setLoading(true);
    try {
      const customer = await dyarRequest<Record<string, unknown>>(`/api/crm/customers/${id}`);
      const units = await dyarRequest<PageResult<Record<string, unknown>>>(`/api/crm/units?customerId=${id}`);
      const relatedLeads = await dyarRequest<PageResult<Record<string, unknown>>>(`/api/crm/leads?customerId=${id}`);
      const interactions = can('interactions.read')
        ? await dyarRequest<{ items: unknown[] }>(`/api/crm/customers/${id}/interactions`)
        : { items: [] };
      setProfile({ customer, units: units.items, leads: relatedLeads.items, interactions: interactions.items });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('تعذر فتح الملف', 'Unable to open profile'));
    } finally {
      setLoading(false);
    }
  };

  const createCustomer = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      const created = await dyarRequest<{ id: string }>('/api/crm/customers', {
        method: 'POST',
        body: JSON.stringify({ fullName: form.fullName, phone: form.phone, source: form.source }),
      });
      if (form.address && form.unitType) {
        await dyarRequest('/api/crm/units', {
          method: 'POST',
          body: JSON.stringify({
            customerId: created.id,
            address: form.address,
            unitType: form.unitType,
            areaM2: form.area,
          }),
        });
      }
      showToast(t('تم حفظ العميل', 'Customer saved'));
      setForm({ ...form, fullName: '', phone: '' });
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t('تعذر الحفظ', 'Save failed'));
    }
  };

  const tabs: Array<{ id: Tab; ar: string; en: string; show: boolean }> = [
    { id: 'dashboard', ar: 'لوحة CRM', en: 'CRM dashboard', show: can('crm.analytics.read') || can('customers.read') },
    { id: 'customers', ar: 'العملاء', en: 'Customers', show: can('customers.read') },
    { id: 'leads', ar: 'الاستفسارات', en: 'Leads', show: can('leads.read') },
    { id: 'calendar', ar: 'المتابعات', en: 'Follow-ups', show: can('leads.follow_up') },
    { id: 'campaigns', ar: 'الحملات', en: 'Campaigns', show: can('advertising.read') },
    { id: 'analytics', ar: 'التحليلات', en: 'Analytics', show: can('crm.analytics.read') },
  ];

  const sources = lookups.filter((item) => item.category === 'acquisition_source');
  const kpi = useMemo(() => metrics || {}, [metrics]);

  if (!can('customers.read') && !can('leads.read')) {
    return <p className="font-body text-body-md text-error">{t('ليست لديك صلاحية عرض إدارة العملاء.', 'You do not have permission to view CRM.')}</p>;
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-headline text-headline-lg text-primary">{t('المبيعات وإدارة العملاء', 'Sales & CRM')}</h1>
          <p className="font-body text-body-sm text-on-surface-variant">
            {t('بيانات حية من الخادم. المشروع التمهيدي لا يُحوّل العميل.', 'Live server data. A preliminary project does not convert the customer.')}
          </p>
        </div>
        <input
          value={q}
          onChange={(event) => setQ(event.target.value)}
          placeholder={t('بحث بالاسم أو الهاتف', 'Search name or phone')}
          className="px-3 py-2 rounded border border-outline-variant bg-surface-container-low min-w-56 text-body-sm"
        />
      </div>
      <div className="flex flex-wrap gap-2">
        {tabs
          .filter((item) => item.show)
          .map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3 py-1.5 rounded font-label text-label-sm ${
                tab === item.id ? 'bg-primary text-on-primary' : 'bg-surface-container text-on-surface'
              }`}
            >
              {lang === 'ar' ? item.ar : item.en}
            </button>
          ))}
      </div>

      {(tab === 'dashboard' || tab === 'analytics') && (
        <section className="grid grid-cols-2 md:grid-cols-4 gap-2">
          {[
            [t('عملاء فريدون', 'Unique customers'), kpi.uniqueCustomers],
            [t('محتملون', 'Potential'), kpi.potentialCustomers],
            [t('فعليون', 'Actual'), kpi.actualCustomers],
            [t('غير محولين', 'Not converted'), kpi.notConvertedCustomers],
            [t('استفسارات الفترة', 'Cohort leads'), kpi.totalLeadsInCohort],
            [t('محولون في نفس المجموعة', 'Converted in cohort'), kpi.convertedLeadsInCohort],
            [t('تحويلات الفترة', 'Period conversions'), kpi.periodConversions],
            [t('عملاء عائدون', 'Returning'), kpi.returningCustomers],
            [t('استفسارات متكررة', 'Repeat inquiries'), kpi.repeatInquiries],
            [t('عقود متكررة', 'Repeat contracts'), kpi.repeatContracts],
            [t('متابعات متأخرة', 'Overdue follow-ups'), kpi.followUpsOverdue],
            [t('معدل التحويل', 'Conversion rate'), kpi.leadConversionRate == null ? '—' : `${Math.round(Number(kpi.leadConversionRate) * 1000) / 10}%`],
          ].map(([label, value]) => (
            <div key={String(label)} className="bg-surface border border-outline-variant rounded-md p-3">
              <p className="font-label text-label-sm text-on-surface-variant">{String(label)}</p>
              <p className="font-headline text-title-md text-primary">{value == null || value === '' ? '—' : String(value)}</p>
            </div>
          ))}
        </section>
      )}

      {tab === 'customers' && (
        <div className="grid lg:grid-cols-[minmax(0,1fr)_20rem] gap-4">
          <section className="bg-surface border border-outline-variant rounded-md overflow-auto">
            <StateBox loading={loading} error={error} empty={!customers?.items.length} emptyText={t('لا يوجد عملاء', 'No customers')}>
              <table className="w-full text-body-sm">
                <thead className="bg-surface-container-low text-on-surface-variant">
                  <tr>
                    <th className="p-2 text-start">{t('الكود', 'Code')}</th>
                    <th className="p-2 text-start">{t('الاسم', 'Name')}</th>
                    <th className="p-2 text-start">{t('الهاتف', 'Phone')}</th>
                    <th className="p-2 text-start">{t('الحالة', 'Lifecycle')}</th>
                  </tr>
                </thead>
                <tbody>
                  {customers?.items.map((item) => (
                    <tr key={String(item.id)} className="border-t border-outline-variant hover:bg-surface-container-low">
                      <td className="p-2 font-mono text-mono-sm">
                        <button type="button" className="text-primary" onClick={() => void openProfile(String(item.id))}>
                          {String(item.code)}
                        </button>
                      </td>
                      <td className="p-2">{String(item.fullName)}</td>
                      <td className="p-2 dir-ltr">{String(item.phone)}</td>
                      <td className="p-2">{String(item.status)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </StateBox>
          </section>
          {can('customers.create') && (
            <form onSubmit={(event) => void createCustomer(event)} className="bg-surface border border-outline-variant rounded-md p-3 flex flex-col gap-2">
              <h2 className="font-headline text-title-sm">{t('عميل جديد', 'New customer')}</h2>
              <input required value={form.fullName} onChange={(event) => setForm({ ...form, fullName: event.target.value })} placeholder={t('الاسم الكامل', 'Full name')} className="px-2 py-1.5 rounded border border-outline-variant bg-surface-container-low" />
              <input required value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} placeholder={t('الهاتف', 'Phone')} className="px-2 py-1.5 rounded border border-outline-variant bg-surface-container-low" />
              <select value={form.source} onChange={(event) => setForm({ ...form, source: event.target.value })} className="px-2 py-1.5 rounded border border-outline-variant bg-surface-container-low">
                {sources.map((item) => (
                  <option key={item.code} value={item.code}>
                    {lang === 'ar' ? item.arName : item.enName}
                  </option>
                ))}
              </select>
              <input value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} placeholder={t('عنوان الوحدة (اختياري)', 'Unit address (optional)')} className="px-2 py-1.5 rounded border border-outline-variant bg-surface-container-low" />
              <input value={form.unitType} onChange={(event) => setForm({ ...form, unitType: event.target.value })} placeholder={t('نوع الوحدة', 'Unit type')} className="px-2 py-1.5 rounded border border-outline-variant bg-surface-container-low" />
              <button type="submit" className="px-3 py-2 rounded bg-primary text-on-primary font-label text-label-sm">
                {t('حفظ', 'Save')}
              </button>
            </form>
          )}
        </div>
      )}

      {tab === 'leads' && (
        <LeadPanel
          loading={loading}
          error={error}
          leads={leads}
          lang={lang}
          can={can}
          onRefresh={() => void load()}
          onToast={showToast}
        />
      )}

      {tab === 'calendar' && (
        <section className="bg-surface border border-outline-variant rounded-md overflow-auto">
          <StateBox loading={loading} error={error} empty={!followUps?.items.length} emptyText={t('لا متابعات', 'No follow-ups')}>
            <table className="w-full text-body-sm">
              <thead className="bg-surface-container-low">
                <tr>
                  <th className="p-2 text-start">{t('التاريخ', 'Date')}</th>
                  <th className="p-2 text-start">{t('الحالة', 'State')}</th>
                  <th className="p-2 text-start">{t('الاستفسار', 'Lead')}</th>
                  <th className="p-2 text-start">{t('ملاحظة', 'Note')}</th>
                  <th className="p-2 text-start">{t('إجراءات', 'Actions')}</th>
                </tr>
              </thead>
              <tbody>
                {followUps?.items.map((item) => (
                  <tr key={String(item.id)} className="border-t border-outline-variant">
                    <td className="p-2">{String(item.follow_date)}</td>
                    <td className="p-2">{String(item.state)}</td>
                    <td className="p-2">{String(item.lead_code)}</td>
                    <td className="p-2">{String(item.ar_note || item.en_note || '')}</td>
                    <td className="p-2 flex flex-wrap gap-1">
                      {item.state !== 'completed' && item.state !== 'cancelled' && (
                        <>
                          <button
                            type="button"
                            className="px-2 py-1 rounded bg-primary text-on-primary"
                            onClick={() =>
                              void dyarRequest(`/api/crm/follow-ups/${item.id}/complete`, { method: 'POST', body: JSON.stringify({}) })
                                .then(() => {
                                  showToast(t('تم إكمال المتابعة', 'Follow-up completed'));
                                  void load();
                                })
                                .catch((err: Error) => showToast(err.message))
                            }
                          >
                            {t('إكمال', 'Complete')}
                          </button>
                          <button
                            type="button"
                            className="px-2 py-1 rounded bg-surface-container-low"
                            onClick={() =>
                              void dyarRequest(`/api/crm/follow-ups/${item.id}/cancel`, {
                                method: 'POST',
                                body: JSON.stringify({ reason: t('إلغاء من الواجهة', 'Cancelled from UI') }),
                              })
                                .then(() => {
                                  showToast(t('تم إلغاء المتابعة', 'Follow-up cancelled'));
                                  void load();
                                })
                                .catch((err: Error) => showToast(err.message))
                            }
                          >
                            {t('إلغاء', 'Cancel')}
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </StateBox>
        </section>
      )}

      {tab === 'campaigns' && (
        <CampaignPanel loading={loading} error={error} campaigns={campaigns} lang={lang} can={can} onRefresh={() => void load()} onToast={showToast} />
      )}

      {tab === 'profile' && profile && (
        <section className="bg-surface border border-outline-variant rounded-md p-4 flex flex-col gap-3">
          <h2 className="font-headline text-title-md text-primary">
            {String((profile.customer as Record<string, unknown>)?.fullName)} · {String((profile.customer as Record<string, unknown>)?.code)}
          </h2>
          <p className="font-body text-body-sm text-on-surface-variant">
            {t('دورة الحياة', 'Lifecycle')}: {String((profile.customer as Record<string, unknown>)?.status)} · {t('التصنيف', 'Classification')}:{' '}
            {String((profile.customer as Record<string, unknown>)?.customerType || '—')}
          </p>
          <p className="font-body text-body-sm dir-ltr">{String((profile.customer as Record<string, unknown>)?.phone)}</p>
          <div className="grid md:grid-cols-3 gap-3 text-body-sm">
            <div>
              <h3 className="font-label text-label-md">{t('الوحدات', 'Units')}</h3>
              {(profile.units as Array<Record<string, unknown>>).map((unit) => (
                <p key={String(unit.id)}>{String(unit.unit_type)} — {String(unit.address)}</p>
              ))}
            </div>
            <div>
              <h3 className="font-label text-label-md">{t('الاستفسارات', 'Leads')}</h3>
              {(profile.leads as Array<Record<string, unknown>>).map((lead) => (
                <p key={String(lead.id)}>{String(lead.code)} · {String(lead.status)}</p>
              ))}
            </div>
            <div>
              <h3 className="font-label text-label-md">{t('التفاعلات', 'Interactions')}</h3>
              {(profile.interactions as Array<Record<string, unknown>>).map((item) => (
                <p key={String(item.id)}>{String(item.channel)} · {String(item.notes || '')}</p>
              ))}
            </div>
          </div>
          {profileId && <p className="font-mono text-mono-sm text-on-surface-variant">{profileId}</p>}
        </section>
      )}
    </div>
  );
}

function LeadPanel({
  loading,
  error,
  leads,
  lang,
  can,
  onRefresh,
  onToast,
}: {
  loading: boolean;
  error: string | null;
  leads: PageResult<Record<string, unknown>> | null;
  lang: 'ar' | 'en';
  can: (code: string) => boolean;
  onRefresh: () => void;
  onToast: (msg: string) => void;
}) {
  const t = (ar: string, en: string) => (lang === 'ar' ? ar : en);
  const [leadForm, setLeadForm] = useState({ fullName: '', phone: '', location: '', area: '120', finish: 'تشطيب كامل' });
  const act = async (path: string, ok: string) => {
    try {
      await dyarRequest(path, { method: 'POST', body: JSON.stringify({}) });
      onToast(ok);
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : t('تعذر التنفيذ', 'Action failed'));
    }
  };
  return (
    <div className="grid lg:grid-cols-[minmax(0,1fr)_20rem] gap-4">
      <section className="bg-surface border border-outline-variant rounded-md overflow-auto">
        <StateBox loading={loading} error={error} empty={!leads?.items.length} emptyText={t('لا استفسارات', 'No leads')}>
          <table className="w-full text-body-sm">
            <thead className="bg-surface-container-low">
              <tr>
                <th className="p-2 text-start">{t('الكود', 'Code')}</th>
                <th className="p-2 text-start">{t('العميل', 'Name')}</th>
                <th className="p-2 text-start">{t('المرحلة', 'Stage')}</th>
                <th className="p-2 text-start">{t('إجراءات', 'Actions')}</th>
              </tr>
            </thead>
            <tbody>
              {leads?.items.map((item) => (
                <tr key={String(item.id)} className="border-t border-outline-variant">
                  <td className="p-2 font-mono text-mono-sm">{String(item.code)}</td>
                  <td className="p-2">{String(item.ar_name || item.en_name)}</td>
                  <td className="p-2">{String(item.status)}</td>
                  <td className="p-2 flex flex-wrap gap-1">
                    {can('projects.create') && item.status !== 'contracted' && (
                      <button
                        type="button"
                        className="px-2 py-1 rounded bg-surface-container-low"
                        onClick={() => void act(`/api/crm/leads/${item.code}/initialize-project`, t('مشروع تمهيدي', 'Preliminary project'))}
                      >
                        {t('مشروع تمهيدي', 'Prelim. project')}
                      </button>
                    )}
                    {can('leads.convert') && item.status !== 'contracted' && (
                      <button
                        type="button"
                        className="px-2 py-1 rounded bg-primary text-on-primary"
                        onClick={() => void act(`/api/crm/leads/${item.code}/confirm-contract`, t('تم تأكيد العقد', 'Contract confirmed'))}
                      >
                        {t('تأكيد عقد', 'Confirm contract')}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </StateBox>
      </section>
      {can('leads.create') && (
        <form
          className="bg-surface border border-outline-variant rounded-md p-3 flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void dyarRequest('/api/crm/leads', {
              method: 'POST',
              body: JSON.stringify({
                fullName: leadForm.fullName,
                phone: leadForm.phone,
                arLoc: leadForm.location,
                enLoc: leadForm.location,
                area: leadForm.area,
                arFinish: leadForm.finish,
                enFinish: leadForm.finish,
                source: 'direct',
              }),
            })
              .then(() => {
                onToast(t('تم تسجيل الاستفسار', 'Inquiry saved'));
                setLeadForm({ ...leadForm, fullName: '', phone: '' });
                onRefresh();
              })
              .catch((err: Error) => onToast(err.message));
          }}
        >
          <h2 className="font-headline text-title-sm">{t('استفسار جديد', 'New inquiry')}</h2>
          <input required value={leadForm.fullName} onChange={(event) => setLeadForm({ ...leadForm, fullName: event.target.value })} placeholder={t('الاسم', 'Name')} className="px-2 py-1.5 rounded border border-outline-variant bg-surface-container-low" />
          <input required value={leadForm.phone} onChange={(event) => setLeadForm({ ...leadForm, phone: event.target.value })} placeholder={t('الهاتف', 'Phone')} className="px-2 py-1.5 rounded border border-outline-variant bg-surface-container-low" />
          <input required value={leadForm.location} onChange={(event) => setLeadForm({ ...leadForm, location: event.target.value })} placeholder={t('الموقع', 'Location')} className="px-2 py-1.5 rounded border border-outline-variant bg-surface-container-low" />
          <input required value={leadForm.area} onChange={(event) => setLeadForm({ ...leadForm, area: event.target.value })} placeholder={t('المساحة', 'Area')} className="px-2 py-1.5 rounded border border-outline-variant bg-surface-container-low" />
          <input required value={leadForm.finish} onChange={(event) => setLeadForm({ ...leadForm, finish: event.target.value })} placeholder={t('التشطيب', 'Finishing')} className="px-2 py-1.5 rounded border border-outline-variant bg-surface-container-low" />
          <button type="submit" className="px-3 py-2 rounded bg-primary text-on-primary font-label text-label-sm">
            {t('حفظ', 'Save')}
          </button>
        </form>
      )}
    </div>
  );
}

function CampaignPanel({
  loading,
  error,
  campaigns,
  lang,
  can,
  onRefresh,
  onToast,
}: {
  loading: boolean;
  error: string | null;
  campaigns: PageResult<Record<string, unknown>> | null;
  lang: 'ar' | 'en';
  can: (code: string) => boolean;
  onRefresh: () => void;
  onToast: (msg: string) => void;
}) {
  const t = (ar: string, en: string) => (lang === 'ar' ? ar : en);
  const [name, setName] = useState('');
  return (
    <div className="grid lg:grid-cols-[minmax(0,1fr)_18rem] gap-4">
      <section className="bg-surface border border-outline-variant rounded-md overflow-auto">
        <StateBox loading={loading} error={error} empty={!campaigns?.items.length} emptyText={t('لا حملات', 'No campaigns')}>
          <table className="w-full text-body-sm">
            <thead className="bg-surface-container-low">
              <tr>
                <th className="p-2 text-start">{t('الكود', 'Code')}</th>
                <th className="p-2 text-start">{t('الاسم', 'Name')}</th>
                <th className="p-2 text-start">{t('المنصة', 'Platform')}</th>
                {can('advertising.financials.read') && <th className="p-2 text-start">{t('الإنفاق', 'Spend')}</th>}
              </tr>
            </thead>
            <tbody>
              {campaigns?.items.map((item) => (
                <tr key={String(item.id)} className="border-t border-outline-variant">
                  <td className="p-2 font-mono text-mono-sm">{String(item.code)}</td>
                  <td className="p-2">{String(item.name)}</td>
                  <td className="p-2">{String(item.platform || '—')}</td>
                  {can('advertising.financials.read') && <td className="p-2">{item.actual_spend != null ? String(item.actual_spend) : '—'}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </StateBox>
      </section>
      {can('advertising.manage') && (
        <form
          className="bg-surface border border-outline-variant rounded-md p-3 flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void dyarRequest('/api/crm/campaigns', { method: 'POST', body: JSON.stringify({ name }) })
              .then(() => {
                onToast(t('تم إنشاء الحملة', 'Campaign created'));
                setName('');
                onRefresh();
              })
              .catch((err: Error) => onToast(err.message));
          }}
        >
          <h2 className="font-headline text-title-sm">{t('حملة جديدة', 'New campaign')}</h2>
          <input value={name} onChange={(event) => setName(event.target.value)} required className="px-2 py-1.5 rounded border border-outline-variant bg-surface-container-low" />
          <button type="submit" className="px-3 py-2 rounded bg-primary text-on-primary font-label text-label-sm">
            {t('حفظ', 'Save')}
          </button>
        </form>
      )}
    </div>
  );
}
