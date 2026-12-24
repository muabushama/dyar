'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart, Button, Cluster, ComboboxField, DatePickerField, DonutChart, ErrorState, FunnelChart, LineChart, Stack, Surface, TextField } from '@/components/ui';
import { getCrmAnalytics, listAssignees, listCampaigns, type CrmAssignee, type CrmCampaign, type CrmLookup } from '@/lib/crm-api';
import type { Lang } from '@/lib/dyar-types';
import { ChartSkeleton, MetricCard, MetricSkeleton, PageIntro, formatCrmMoney, later, lookupCombobox, lookupLabel, stageLabel, tFor } from './crm-ui';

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
  can,
  lookups,
}: {
  lang: Lang;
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
  const [filtersOpen, setFiltersOpen] = useState(true);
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

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await getCrmAnalytics(params));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('تعذر التحميل', 'Unable to load'));
    } finally {
      setLoading(false);
    }
  }, [params, t]);

  useEffect(() => later(() => void load()), [load]);
  useEffect(
    () =>
      later(() => {
        if (can('advertising.read')) {
          void listCampaigns({ limit: 50 }).then((page) => setCampaigns(page.items)).catch(() => setCampaigns([]));
        }
        if (can('leads.update')) {
          void listAssignees().then((page) => setAssignees(page.items)).catch(() => setAssignees([]));
        }
      }),
    [can]
  );

  const active = Object.entries(filters).filter(([key, value]) => value && !['preset', 'from', 'to', 'grain'].includes(key));

  return (
    <Stack>
      <PageIntro
        title={t('التقارير والتحليلات', 'Reports and analytics')}
        description={t(
          'تحليل دورة حياة العملاء، التحويل، الحملات، وأداء الموظفين. المؤشرات مدى الحياة منفصلة عن مؤشرات الفترة المحددة.',
          'Analyze customer lifecycle, conversion, campaigns, and employee performance. Lifetime metrics are labeled separately from the selected period.'
        )}
      />
      <Cluster>
        {(
          [
            ['today', t('اليوم', 'Today')],
            ['yesterday', t('أمس', 'Yesterday')],
            ['week', t('هذا الأسبوع', 'This week')],
            ['month', t('هذا الشهر', 'This month')],
            ['lastMonth', t('الشهر الماضي', 'Last month')],
            ['year', t('هذه السنة', 'This year')],
            ['custom', t('فترة مخصصة', 'Custom range')],
          ] as Array<[string, string]>
        ).map(([id, label]) => (
          <Button
            key={id}
            size="sm"
            variant={filters.preset === id ? 'primary' : 'outline'}
            onClick={() => setFilters({ ...filters, preset: id, ...(id === 'custom' ? {} : rangeFor(id)) })}
          >
            {label}
          </Button>
        ))}
      </Cluster>
      <Button size="sm" variant={filtersOpen ? 'primary' : 'outline'} onClick={() => setFiltersOpen((current) => !current)}>
        {t('تصفية متقدمة', 'Advanced filters')}
      </Button>
      {filtersOpen ? (
      <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-4">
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
          options={campaigns.map((item) => ({ value: item.id, label: item.name, hint: item.platform || undefined }))}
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
          label={t('مرحلة الفرصة', 'Opportunity stage')}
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
      {active.length ? (
        <Cluster>
          {active.map(([key, value]) => {
            const campaign = campaigns.find((item) => item.id === value);
            const person = assignees.find((item) => item.id === value);
            const shown =
              campaign?.name ||
              (person ? (lang === 'ar' ? person.arName : person.enName) : null) ||
              lookupLabel(lookups, 'acquisition_source', value, lang) ||
              lookupLabel(lookups, 'customer_classification', value, lang) ||
              value;
            return (
              <span key={key} className="crm-chip">
                {shown}
              </span>
            );
          })}
          <Button size="sm" variant="outline" onClick={() => setFilters({ ...emptyFilters, ...rangeFor('month') })}>
            {t('إعادة التصفية', 'Reset filters')}
          </Button>
        </Cluster>
      ) : null}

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
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              [t('عملاء فريدون (مدى الحياة)', 'Unique customers (lifetime)'), data.uniqueCustomers],
              [t('تسجيلات الفترة', 'Registrations in period'), data.newlyRegistered],
              [t('فرص الفترة', 'Opportunities in period'), data.totalLeadsInCohort],
              [t('تحويلات الفترة', 'Period conversions'), data.periodConversions],
              [t('عملاء عائدون', 'Returning customers'), data.returningCustomers],
              [t('استفسارات متكررة', 'Repeat inquiries'), data.repeatInquiries],
              [t('عقود متكررة', 'Repeat contracts'), data.repeatContracts],
              [t('مشاريع متعاقدة', 'Contracted projects'), data.contractedProjectCount],
              [
                t('معدل تحويل الفرص', 'Opportunity conversion rate'),
                data.leadConversionRate == null ? '—' : `${Math.round(Number(data.leadConversionRate) * 1000) / 10}%`,
              ],
              [
                t('معدل تحويل العملاء', 'Customer conversion rate'),
                Number(data.uniqueCustomers) ? `${Math.round((Number(data.actualCustomers) / Number(data.uniqueCustomers)) * 1000) / 10}%` : '—',
              ],
            ].map(([label, value]) => (
              <MetricCard key={String(label)} label={String(label)} value={value == null || value === '' ? '—' : String(value)} />
            ))}
          </div>
          {can('advertising.financials.read') ? (
            <Surface>
              <h3 className="font-headline text-title-md text-primary">{t('إنفاق التسويق', 'Marketing spend')}</h3>
              <p className="mt-2 font-body text-body-sm">
                {t('تكلفة الفرصة مدى الحياة', 'Lifetime cost per opportunity')}: {data.lifetimeCostPerLead == null ? t('غير متاح', 'Unavailable') : formatCrmMoney(data.lifetimeCostPerLead, lang)}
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
          <div className="grid gap-4 lg:grid-cols-2">
            <Surface>
              <h3 className="mb-3 font-headline text-[18px] font-semibold text-on-surface">{t('اتجاه الاكتساب والفرص والتحويل', 'Acquisition, opportunities, and conversion')}</h3>
              <LineChart
                empty={t('لا بيانات', 'No data')}
                points={((data.acquisitionTrend as Array<{ bucket: string; count: number }>) || []).map((item) => ({
                  label: item.bucket,
                  value: item.count,
                }))}
              />
            </Surface>
            <Surface>
              <h3 className="mb-3 font-headline text-title-md text-primary">{t('اتجاه فرص المبيعات', 'Sales opportunity trend')}</h3>
              <LineChart
                empty={t('لا بيانات', 'No data')}
                points={((data.trend as Array<{ bucket: string; captured: string }>) || []).map((item) => ({
                  label: item.bucket,
                  value: Number(item.captured),
                }))}
              />
            </Surface>
            <Surface>
              <h3 className="mb-3 font-headline text-title-md text-primary">{t('قمع التحويل', 'Conversion funnel')}</h3>
              <FunnelChart
                empty={t('لا بيانات', 'No data')}
                steps={((data.conversionFunnel as Array<{ status: string; count: number }>) || []).map((item) => ({
                  label: stageLabel(item.status, lang),
                  value: item.count,
                }))}
              />
            </Surface>
            <Surface>
              <h3 className="mb-3 font-headline text-[18px] font-semibold text-on-surface">{t('توزيع تصنيفات العملاء', 'Customer classification distribution')}</h3>
              <DonutChart
                empty={t('لا بيانات', 'No data')}
                items={((data.customersByClassification as Array<{ classification: string | null; count: number }>) || []).map((item) => ({
                  label: lookupLabel(lookups, 'customer_classification', item.classification, lang),
                  value: item.count,
                }))}
              />
            </Surface>
            <Surface>
              <h3 className="mb-3 font-headline text-title-md text-primary">{t('مصادر الوصول', 'Acquisition sources')}</h3>
              <BarChart
                empty={t('لا بيانات', 'No data')}
                items={((data.leadsBySource as Array<{ source: string; n: string }>) || []).map((item) => ({
                  label: lookupLabel(lookups, 'acquisition_source', item.source, lang),
                  value: Number(item.n),
                }))}
              />
            </Surface>
            <Surface>
              <h3 className="mb-3 font-headline text-[18px] font-semibold text-on-surface">{t('أداء فريق المبيعات', 'Sales team performance')}</h3>
              <BarChart
                empty={t('لا بيانات', 'No data')}
                items={((data.leadsByEmployee as Array<{ assigned_user_id: string | null; n: string }>) || []).map((item) => {
                  const person = assignees.find((row) => row.id === item.assigned_user_id);
                  return {
                    label: person ? (lang === 'ar' ? person.arName : person.enName) : t('غير معيّن', 'Unassigned'),
                    value: Number(item.n),
                  };
                })}
              />
            </Surface>
            <Surface>
              <h3 className="mb-3 font-headline text-title-md text-primary">{t('مقارنة الحملات', 'Campaign comparison')}</h3>
              <BarChart
                empty={t('لا بيانات', 'No data')}
                items={((data.campaignConversion as Array<{ campaignName: string | null; captured: number }>) || []).map((item) => ({
                  label: item.campaignName || t('بدون حملة', 'No campaign'),
                  value: item.captured,
                }))}
              />
            </Surface>
            <Surface>
              <h3 className="mb-3 font-headline text-title-md text-primary">{t('أنواع الوحدات', 'Unit types')}</h3>
              <BarChart
                empty={t('لا بيانات', 'No data')}
                items={((data.unitTypeDistribution as Array<{ unitType: string; count: number }>) || []).map((item) => ({
                  label: lookupLabel(lookups, 'unit_type', item.unitType, lang),
                  value: item.count,
                }))}
              />
            </Surface>
            <Surface>
              <h3 className="mb-3 font-headline text-title-md text-primary">{t('المواقع', 'Locations')}</h3>
              <BarChart
                empty={t('لا بيانات', 'No data')}
                items={((data.locationDistribution as Array<{ location: string | null; count: number }>) || []).map((item) => ({
                  label: item.location || t('غير محدد', 'Unspecified'),
                  value: item.count,
                }))}
              />
            </Surface>
            <Surface>
              <h3 className="mb-3 font-headline text-title-md text-primary">{t('حالة التشطيب', 'Finishing status')}</h3>
              <BarChart
                empty={t('لا بيانات', 'No data')}
                items={((data.finishingDistribution as Array<{ finishing: string | null; count: number }>) || []).map((item) => ({
                  label: item.finishing ? lookupLabel(lookups, 'finishing_condition', item.finishing, lang) : t('غير محدد', 'Unspecified'),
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
