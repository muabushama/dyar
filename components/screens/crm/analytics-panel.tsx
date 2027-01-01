'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Cluster, ComboboxField, DataTable, DatePickerField, DonutChart, ErrorState, FunnelChart, GroupedBarChart, LineChart, Stack, Surface, TextField } from '@/components/ui';
import { getCrmAnalytics, listAssignees, listCampaigns, type CrmAssignee, type CrmCampaign, type CrmLookup } from '@/lib/crm-api';
import { isAccessDenied } from '@/lib/dyar-api';
import { getSyncEpoch } from '@/lib/sync/session-epoch';
import { peekGet } from '@/lib/crm-cache';
import { RESOURCE_FAMILIES } from '@/lib/sync/registry';
import { useResourceSync } from '@/lib/sync/use-resource-sync';
import { toQuery } from '@/lib/module-api';
import type { Lang } from '@/lib/dyar-types';
import { ChartSkeleton, CrmIcon, FilterChip, MetricCard, MetricSkeleton, PageIntro, ViewToggle, formatCrmMoney, formatPercent, later, lookupCombobox, lookupLabel, stageLabel, tFor } from './crm-ui';

function iso(date: Date) {
  return date.toISOString().slice(0, 10);
}

function rangeFor(preset: string): { from: string; to: string } {
  const now = new Date();
  const today = iso(now);
  if (preset === 'today') return { from: today, to: today };
  if (preset === 'yesterday') {
    const day = new Date(now);
    day.setDate(day.getDate() - 1);
    const value = iso(day);
    return { from: value, to: value };
  }
  if (preset === 'week') {
    const start = new Date(now);
    start.setDate(now.getDate() - now.getDay());
    return { from: iso(start), to: today };
  }
  if (preset === 'month') return { from: `${today.slice(0, 7)}-01`, to: today };
  if (preset === 'lastMonth') {
    const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const end = new Date(now.getFullYear(), now.getMonth(), 0);
    return { from: iso(start), to: iso(end) };
  }
  if (preset === 'year') return { from: `${today.slice(0, 4)}-01-01`, to: today };
  return { from: `${today.slice(0, 4)}-01-01`, to: today };
}

const emptyFilters = {
  preset: 'month',
  from: '',
  to: '',
  grain: 'month',
  customerType: '',
  status: '',
  source: '',
  campaignId: '',
  platform: '',
  assignedUserId: '',
  leadStatus: '',
  unitType: '',
  location: '',
  finishingStatus: '',
};

export function AnalyticsPanel({
  lang,
  visible = true,
  can,
  lookups,
}: {
  lang: Lang;
  visible?: boolean;
  can: (code: string) => boolean;
  lookups: CrmLookup[];
}) {
  const t = tFor(lang);
  const [filters, setFilters] = useState(() => ({ ...emptyFilters, ...rangeFor('month') }));
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [campaigns, setCampaigns] = useState<CrmCampaign[]>([]);
  const [assignees, setAssignees] = useState<CrmAssignee[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const types = lookupCombobox(lookups, 'customer_classification', lang);
  const sources = lookupCombobox(lookups, 'acquisition_source', lang);
  const platforms = lookupCombobox(lookups, 'campaign_platform', lang);
  const unitTypes = lookupCombobox(lookups, 'unit_type', lang);

  const params = useMemo(
    () => ({
      from: filters.from,
      to: filters.to,
      grain: filters.grain,
      customerType: filters.customerType || undefined,
      status: filters.status || undefined,
      source: filters.source || undefined,
      campaignId: filters.campaignId || undefined,
      platform: filters.platform || undefined,
      assignedUserId: filters.assignedUserId || undefined,
      leadStatus: filters.leadStatus || undefined,
      unitType: filters.unitType || undefined,
      location: filters.location || undefined,
      finishingStatus: filters.finishingStatus || undefined,
    }),
    [filters]
  );

  const loadGen = useRef(0);
  const load = useCallback(async (fresh = false) => {
    const gen = ++loadGen.current;
    const epoch = getSyncEpoch();
    const cached = fresh ? undefined : peekGet<Record<string, unknown>>(`/api/crm/analytics${toQuery(params)}`);
    if (cached) {
      setData(cached.value);
      setLoading(false);
    }
    setError(null);
    try {
      const next = await getCrmAnalytics(params, fresh ? { skipCache: true } : {});
      if (gen !== loadGen.current || epoch !== getSyncEpoch()) return;
      setData(next);
    } catch (err) {
      if (gen !== loadGen.current || epoch !== getSyncEpoch()) return;
      if (isAccessDenied(err)) setData(null);
      setError(err instanceof Error ? err.message : t('تعذر التحميل', 'Unable to load'));
    } finally {
      if (gen === loadGen.current && epoch === getSyncEpoch()) setLoading(false);
    }
  }, [params, t]);

  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    if (!visible) return;
    return later(() => void loadRef.current());
  }, [visible, params]);

  useResourceSync([RESOURCE_FAMILIES.analytics], {
    visible,
    onInvalidate: ({ fresh }) => void load(fresh),
  });
  useEffect(
    () => {
      if (!visible) return;
      return later(() => {
        if (can('advertising.read')) {
          void listCampaigns({ limit: 50 }).then((page) => setCampaigns(page.items)).catch(() => setCampaigns([]));
        }
        if (can('leads.update')) {
          void listAssignees().then((page) => setAssignees(page.items)).catch(() => setAssignees([]));
        }
      });
    },
    [can, visible]
  );

  const activeFilters = Object.entries(filters).filter(([key, value]) => value && !['preset', 'from', 'to', 'grain'].includes(key));

  return (
    <Stack>
      <PageIntro
        title={t('التقارير والتحليلات', 'Reports and analytics')}
        description={t(
          'تحليلات ذكاء الأعمال لمعدلات التحويل، أداء الحملات، وكفاءة فريق المبيعات. تحويل العملاء منفصل عن تحويل الطلبات.',
          'Business intelligence for conversion rates, campaign performance, and sales-team efficiency. Customer conversion is labeled separately from customer request conversion.'
        )}
        actions={
          <Cluster>
            <ComboboxField
              label={t('الفترة', 'Range')}
              value={filters.preset}
              onChange={(value) => setFilters({ ...filters, preset: value, ...(value === 'custom' ? {} : rangeFor(value)) })}
              options={[
                { value: 'today', label: t('اليوم', 'Today') },
                { value: 'yesterday', label: t('أمس', 'Yesterday') },
                { value: 'week', label: t('هذا الأسبوع', 'This week') },
                { value: 'month', label: t('هذا الشهر', 'This month') },
                { value: 'lastMonth', label: t('الشهر الماضي', 'Last month') },
                { value: 'year', label: t('هذه السنة', 'This year') },
                { value: 'custom', label: t('فترة مخصصة', 'Custom range') },
              ]}
              placeholder={t('الفترة', 'Range')}
              searchPlaceholder={t('بحث', 'Search')}
              emptyText={t('لا نتائج', 'No matches')}
            />
            {filters.preset === 'custom' ? (
              <>
                <DatePickerField lang={lang} label={t('من', 'From')} value={filters.from} onChange={(value) => setFilters({ ...filters, from: value, preset: 'custom' })} />
                <DatePickerField lang={lang} label={t('إلى', 'To')} value={filters.to} onChange={(value) => setFilters({ ...filters, to: value, preset: 'custom' })} />
              </>
            ) : null}
            <Button
              size="sm"
              variant="outline"
              className={filtersOpen || activeFilters.length ? 'border-primary bg-primary-container text-on-primary-container' : ''}
              onClick={() => setFiltersOpen((current) => !current)}
            >
              <CrmIcon name="tune" />
              {t('تصفية متقدمة', 'Advanced filters')}
              {activeFilters.length ? ` (${activeFilters.length})` : ''}
            </Button>
          </Cluster>
        }
      />
      <div className="crm-toolbar">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-label text-label-sm text-on-surface-variant">{t('الفلاتر النشطة', 'Active filters')}:</span>
            {activeFilters.length ? (
              activeFilters.map(([key, value]) => {
                const campaign = campaigns.find((item) => item.id === value);
                const person = assignees.find((item) => item.id === value);
                const shown =
                  campaign?.name ||
                  (person ? (lang === 'ar' ? person.arName : person.enName) : null) ||
                  lookupLabel(lookups, 'acquisition_source', value, lang) ||
                  lookupLabel(lookups, 'customer_classification', value, lang) ||
                  value;
                return <FilterChip key={key} label={String(shown)} active onClear={() => setFilters({ ...filters, [key]: '' })} />;
              })
            ) : (
              <span className="font-body text-body-sm text-on-surface-variant">{t('لا فلاتر إضافية', 'No extra filters')}</span>
            )}
          </div>
          <ViewToggle
            value={filters.grain}
            onChange={(id) => setFilters({ ...filters, grain: id })}
            options={[
              { id: 'day', label: t('يومي', 'Daily'), icon: 'today' },
              { id: 'week', label: t('أسبوعي', 'Weekly'), icon: 'date_range' },
              { id: 'month', label: t('شهري', 'Monthly'), icon: 'calendar_month' },
              { id: 'year', label: t('سنوي', 'Yearly'), icon: 'event' },
            ]}
          />
        </div>
      {filtersOpen ? (
      <div className="grid gap-3 border-t border-outline-variant pt-4 md:grid-cols-3 xl:grid-cols-4">
        <DatePickerField lang={lang} label={t('من', 'From')} value={filters.from} onChange={(value) => setFilters({ ...filters, from: value, preset: 'custom' })} />
        <DatePickerField lang={lang} label={t('إلى', 'To')} value={filters.to} onChange={(value) => setFilters({ ...filters, to: value, preset: 'custom' })} />
        <ComboboxField
          label={t('التجميع', 'Grouping')}
          value={filters.grain}
          onChange={(value) => setFilters({ ...filters, grain: value })}
          options={[
            { value: 'day', label: t('يومي', 'Daily') },
            { value: 'week', label: t('أسبوعي', 'Weekly') },
            { value: 'month', label: t('شهري', 'Monthly') },
            { value: 'year', label: t('سنوي', 'Yearly') },
          ]}
          placeholder={t('اختر التجميع', 'Select grouping')}
          searchPlaceholder={t('بحث', 'Search')}
          emptyText={t('لا نتائج', 'No matches')}
        />
        <ComboboxField label={t('التصنيف', 'Classification')} value={filters.customerType} onChange={(value) => setFilters({ ...filters, customerType: value })} options={types} placeholder={t('الكل', 'All')} searchPlaceholder={t('بحث', 'Search')} emptyText={t('لا نتائج', 'No matches')} />
        <ComboboxField
          label={t('دورة الحياة', 'Lifecycle')}
          value={filters.status}
          onChange={(value) => setFilters({ ...filters, status: value })}
          options={[
            { value: 'potential', label: t('محتمل', 'Potential') },
            { value: 'actual', label: t('فعلي', 'Actual') },
            { value: 'not_converted', label: t('غير محوّل', 'Not converted') },
          ]}
          placeholder={t('الكل', 'All')}
          searchPlaceholder={t('بحث', 'Search')}
          emptyText={t('لا نتائج', 'No matches')}
        />
        <ComboboxField label={t('مصدر الوصول', 'Acquisition source')} value={filters.source} onChange={(value) => setFilters({ ...filters, source: value })} options={sources} placeholder={t('الكل', 'All')} searchPlaceholder={t('بحث', 'Search')} emptyText={t('لا نتائج', 'No matches')} />
        <ComboboxField
          label={t('الحملة الإعلانية', 'Advertising campaign')}
          value={filters.campaignId}
          onChange={(value) => setFilters({ ...filters, campaignId: value })}
          options={campaigns.map((item) => ({
            value: item.id,
            label: item.name,
            hint: lookupLabel(lookups, 'campaign_platform', item.platform, lang),
          }))}
          placeholder={t('الكل', 'All')}
          searchPlaceholder={t('بحث', 'Search')}
          emptyText={t('لا نتائج', 'No matches')}
        />
        <ComboboxField label={t('المنصة', 'Platform')} value={filters.platform} onChange={(value) => setFilters({ ...filters, platform: value })} options={platforms} placeholder={t('الكل', 'All')} searchPlaceholder={t('بحث', 'Search')} emptyText={t('لا نتائج', 'No matches')} />
        <ComboboxField
          label={t('موظف المبيعات المسؤول', 'Assigned sales employee')}
          value={filters.assignedUserId}
          onChange={(value) => setFilters({ ...filters, assignedUserId: value })}
          options={assignees.map((item) => ({ value: item.id, label: lang === 'ar' ? item.arName : item.enName }))}
          placeholder={t('الكل', 'All')}
          searchPlaceholder={t('بحث', 'Search')}
          emptyText={t('لا نتائج', 'No matches')}
        />
        <ComboboxField
          label={t('مرحلة الطلب', 'Request stage')}
          value={filters.leadStatus}
          onChange={(value) => setFilters({ ...filters, leadStatus: value })}
          options={[
            { value: 'new', label: t('طلب جديد', 'New request') },
            { value: 'visit', label: t('تواصل ومعاينة', 'Contact and visit') },
            { value: 'drawings', label: t('رسومات', 'Drawings') },
            { value: 'negotiation', label: t('عرض سعر', 'Quotation') },
            { value: 'contracted', label: t('متعاقد', 'Contracted') },
            { value: 'lost', label: t('لم يتم التعاقد', 'Not contracted') },
          ]}
          placeholder={t('الكل', 'All')}
          searchPlaceholder={t('بحث', 'Search')}
          emptyText={t('لا نتائج', 'No matches')}
        />
        <ComboboxField label={t('نوع الوحدة', 'Unit type')} value={filters.unitType} onChange={(value) => setFilters({ ...filters, unitType: value })} options={unitTypes} placeholder={t('الكل', 'All')} searchPlaceholder={t('بحث', 'Search')} emptyText={t('لا نتائج', 'No matches')} />
        <TextField label={t('حالة التشطيب', 'Finishing status')} value={filters.finishingStatus} onChange={(event) => setFilters({ ...filters, finishingStatus: event.target.value })} />
        <ComboboxField
          label={t('الموقع', 'Location')}
          value={filters.location}
          onChange={(value) => setFilters({ ...filters, location: value })}
          options={[]}
          placeholder={t('اكتب الموقع في البحث', 'Type a location in search')}
          searchPlaceholder={t('الموقع', 'Location')}
          emptyText={filters.location || t('أدخل موقعاً', 'Enter a location')}
          onSearch={(query) => setFilters({ ...filters, location: query })}
        />
      </div>
      ) : null}
      </div>

      {loading && !data ? (
        <>
          <MetricSkeleton count={8} />
          <div className="grid gap-4 lg:grid-cols-2">
            <ChartSkeleton />
            <ChartSkeleton />
          </div>
        </>
      ) : error && !data ? (
        <ErrorState message={error} onRetry={() => void load()} retryLabel={t('إعادة المحاولة', 'Retry')} />
      ) : data ? (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-6">
            <MetricCard icon="group" label={t('عملاء فريدون (مدى الحياة)', 'Unique customers (lifetime)')} value={String(data.uniqueCustomers ?? '—')} />
            <MetricCard icon="handshake" label={t('طلبات الفترة', 'Customer requests in period')} value={String(data.totalLeadsInCohort ?? '—')} />
            <MetricCard
              icon="percent"
              iconTone="success"
              label={t('معدل تحويل العملاء', 'Customer conversion rate')}
              value={Number(data.uniqueCustomers) ? formatPercent(Number(data.actualCustomers) / Number(data.uniqueCustomers)) : '—'}
              tone="success"
              hint={t('فعلي ÷ فريد مدى الحياة', 'Actual ÷ unique lifetime')}
            />
            <MetricCard
              icon="trending_up"
              iconTone="info"
              label={t('معدل تحويل الطلبات', 'Customer request conversion rate')}
              value={data.leadConversionRate == null ? '—' : formatPercent(Number(data.leadConversionRate))}
              hint={t('تعاقدات الفترة ÷ طلبات نفس فترة الالتقاط', 'Period contracts ÷ same capture-cohort customer requests')}
            />
            <MetricCard icon="replay" iconTone="primary" label={t('العملاء العائدون', 'Returning customers')} value={String(data.returningCustomers ?? '—')} tone="primary" />
            <MetricCard icon="apartment" iconTone="success" label={t('المشاريع المتعاقدة', 'Contracted projects')} value={String(data.contractedProjectCount ?? '—')} tone="success" />
          </div>
          {can('advertising.financials.read') ? (
            <Surface>
              <h3 className="font-headline text-title-md text-primary">{t('إنفاق التسويق', 'Marketing spend')}</h3>
              <p className="mt-2 font-body text-body-sm">
                {t('تكلفة الطلب مدى الحياة', 'Lifetime cost per customer request')}: {data.lifetimeCostPerLead == null ? t('غير متاح', 'Unavailable') : formatCrmMoney(data.lifetimeCostPerLead, lang)}
              </p>
              <p className="font-body text-body-sm">
                {t('تكلفة العميل المكتسب مدى الحياة', 'Lifetime cost per acquired customer')}:{' '}
                {data.lifetimeCostPerAcquiredCustomer == null ? t('غير متاح', 'Unavailable') : formatCrmMoney(data.lifetimeCostPerAcquiredCustomer, lang)}
              </p>
              <p className="font-body text-body-sm text-on-surface-variant">
                {t('تكلفة الفترة غير متاحة لأن إنفاق الفترة التاريخية غير مسجّل.', 'Period cost is unavailable because historical period spend is not recorded.')}
              </p>
            </Surface>
          ) : null}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <Surface className="lg:col-span-8">
              <h3 className="mb-1 font-headline text-[18px] font-semibold text-on-surface">{t('اتجاه الاكتساب والطلبات والتحويل', 'Acquisition, customer requests, and conversion')}</h3>
              <p className="mb-3 font-body text-body-sm text-on-surface-variant">{t('مقارنة العملاء الجدد، الطلبات، والتعاقدات دون اختراع بيانات تاريخية.', 'Compare new customers, customer requests, and contracts without inventing historical points.')}</p>
              {(() => {
                const acquisition = ((data.acquisitionTrend as Array<{ bucket: string; count: number }>) || []);
                const trend = ((data.trend as Array<{ bucket: string; captured: string; periodConversions?: string }>) || []);
                const categories = (trend.length ? trend : acquisition).map((item) => item.bucket);
                return (
                  <GroupedBarChart
                    empty={t('لا بيانات', 'No data')}
                    categories={categories}
                    series={[
                      {
                        label: t('عملاء جدد', 'New customers'),
                        color: 'var(--dyar-chart-2)',
                        values: categories.map((bucket) => acquisition.find((item) => item.bucket === bucket)?.count || 0),
                      },
                      {
                        label: t('طلبات العملاء', 'Customer requests'),
                        color: 'var(--dyar-chart-1)',
                        values: categories.map((bucket) => Number(trend.find((item) => item.bucket === bucket)?.captured || 0)),
                      },
                      {
                        label: t('تعاقدات', 'Contracts'),
                        color: 'var(--dyar-chart-3)',
                        values: categories.map((bucket) => Number(trend.find((item) => item.bucket === bucket)?.periodConversions || 0)),
                      },
                    ]}
                  />
                );
              })()}
            </Surface>
            <Surface className="lg:col-span-4">
              <h3 className="mb-3 font-headline text-[18px] font-semibold text-on-surface">{t('توزيع تصنيفات العملاء', 'Customer classification distribution')}</h3>
              <DonutChart
                empty={t('لا بيانات', 'No data')}
                centerLabel={String(
                  ((data.customersByClassification as Array<{ count: number }>) || []).reduce((sum, item) => sum + item.count, 0) || ''
                )}
                items={((data.customersByClassification as Array<{ classification: string | null; count: number }>) || []).map((item) => ({
                  id: item.classification || 'unspecified',
                  label: lookupLabel(lookups, 'customer_classification', item.classification, lang),
                  value: item.count,
                }))}
              />
            </Surface>
            <Surface className="lg:col-span-6">
              <h3 className="mb-3 font-headline text-[18px] font-semibold text-on-surface">{t('قمع التحويل', 'Conversion funnel')}</h3>
              <p className="mb-3 font-body text-body-sm text-on-surface-variant">
                {t(
                  'توزيع المرحلة الحالية من كل طلبات الاكتساب في الفترة. التحويل التراكمي هو المتعاقد ÷ نفس المجموعة.',
                  'Current-stage share of the full capture cohort. Cumulative conversion is contracted ÷ the same cohort.'
                )}
              </p>
              <FunnelChart
                empty={t('لا بيانات', 'No data')}
                denominator={Number(data.funnelDenominator ?? data.totalLeadsInCohort ?? 0)}
                steps={((data.conversionFunnel as Array<{ status: string; count: number }>) || []).map((item) => ({
                  id: item.status,
                  label: stageLabel(item.status, lang),
                  value: item.count,
                }))}
              />
            </Surface>
            <Surface className="lg:col-span-6">
              <h3 className="mb-3 font-headline text-[18px] font-semibold text-on-surface">{t('اتجاه طلبات العملاء', 'Customer request trend')}</h3>
              <LineChart
                empty={t('لا بيانات', 'No data')}
                points={((data.trend as Array<{ bucket: string; captured: string }>) || []).map((item) => ({
                  id: item.bucket,
                  label: item.bucket,
                  value: Number(item.captured),
                }))}
              />
            </Surface>
          </div>
          <Surface>
            <header className="mb-3 border-b border-outline-variant pb-3">
              <h3 className="font-headline text-[18px] font-semibold text-on-surface">{t('أداء فريق المبيعات', 'Sales team performance')}</h3>
              <p className="font-body text-body-sm text-on-surface-variant">{t('طلبات الفترة حسب الموظف المسؤول. التحويل يظهر فقط إذا توفرت التعاقدات لنفس الموظف في هذه المجموعة.', 'Period customer requests by assigned employee. Conversion is shown only when contracted counts exist in this dataset.')}</p>
            </header>
            <DataTable
              empty={t('لا بيانات', 'No data')}
              rowKey={(row) => row.id}
              rows={((data.leadsByEmployee as Array<{ assigned_user_id: string | null; n: string }>) || []).map((item) => {
                const person = assignees.find((row) => row.id === item.assigned_user_id);
                return {
                  id: item.assigned_user_id || 'unassigned',
                  name: person ? (lang === 'ar' ? person.arName : person.enName) : t('غير معيّن', 'Unassigned'),
                  n: Number(item.n),
                };
              })}
              columns={[
                { key: 'name', header: t('الموظف المسؤول', 'Assigned employee') },
                { key: 'n', header: t('الطلبات في الفترة', 'Customer requests in period'), numeric: true },
              ]}
            />
          </Surface>
          <div className="grid gap-4 lg:grid-cols-2">
            <Surface>
              <h3 className="mb-3 font-headline text-[18px] font-semibold text-on-surface">{t('مقارنة الحملات (طلبات مرتبطة فقط)', 'Campaign comparison (attributed customer requests only)')}</h3>
              <GroupedBarChart
                empty={t('لا بيانات', 'No data')}
                categories={((data.campaignConversion as Array<{ campaignId: string | null; campaignName: string | null; captured: number; contractedInCohort: number }>) || [])
                  .filter((item) => item.campaignId)
                  .map((item) => item.campaignName || t('حملة', 'Campaign'))}
                series={[
                  {
                    label: t('ملتقطة', 'Captured'),
                    color: 'var(--dyar-chart-2)',
                    values: ((data.campaignConversion as Array<{ campaignId: string | null; captured: number }>) || []).filter((item) => item.campaignId).map((item) => item.captured),
                  },
                  {
                    label: t('متعاقدة', 'Contracted'),
                    color: 'var(--dyar-chart-3)',
                    values: ((data.campaignConversion as Array<{ campaignId: string | null; contractedInCohort: number }>) || []).filter((item) => item.campaignId).map((item) => Number(item.contractedInCohort || 0)),
                  },
                ]}
              />
            </Surface>
            <Surface>
              <h3 className="mb-3 font-headline text-[18px] font-semibold text-on-surface">{t('أنواع الوحدات', 'Unit types')}</h3>
              <DonutChart
                empty={t('لا بيانات', 'No data')}
                centerLabel={String(
                  ((data.unitTypeDistribution as Array<{ count: number }>) || []).reduce((sum, item) => sum + item.count, 0) || ''
                )}
                items={((data.unitTypeDistribution as Array<{ unitType: string; count: number }>) || []).map((item) => ({
                  id: item.unitType,
                  label: lookupLabel(lookups, 'unit_type', item.unitType, lang),
                  value: item.count,
                }))}
              />
            </Surface>
          </div>
          <Surface>
            <h3 className="font-headline text-title-md text-primary">{t('أداء المتابعات', 'Follow-up performance')}</h3>
            <p className="mt-2 font-body text-body-sm">
              {t('مكتملة في الفترة', 'Completed in period')}: {String(data.followUpsCompleted ?? '—')}
            </p>
            <p className="font-body text-body-sm">
              {t('متأخرة حالياً', 'Currently overdue')}: {String(data.followUpsOverdue ?? '—')}
            </p>
          </Surface>
        </>
      ) : null}
    </Stack>
  );
}
