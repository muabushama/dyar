'use client';

import type { ReactNode } from 'react';
import {
  Button,
  Cluster,
  ComboboxField,
  Dialog,
  EmptyState,
  ErrorState,
  Skeleton,
  type ComboboxOption,
  type SelectOption,
} from '@/components/ui';
import type { CrmAssignee, CrmLookup } from '@/lib/crm-api';
import type { Lang } from '@/lib/dyar-types';
import { moneyFormat, moneyFromInput } from '@/lib/money';

export type Translate = (ar: string, en: string) => string;

const tAr: Translate = (ar) => ar;
const tEn: Translate = (_ar, en) => en;

export function tFor(lang: Lang): Translate {
  return lang === 'ar' ? tAr : tEn;
}

export function later(run: () => void): () => void {
  let cancelled = false;
  queueMicrotask(() => {
    if (!cancelled) run();
  });
  return () => {
    cancelled = true;
  };
}

export const STAGE_OPTIONS: Array<{ value: string; ar: string; en: string; shortAr: string; shortEn: string }> = [
  { value: 'new', ar: 'طلب جديد', en: 'New request', shortAr: 'طلب جديد', shortEn: 'New' },
  { value: 'visit', ar: 'جاري التواصل والمتابعة / المعاينة', en: 'Contact and site visit', shortAr: 'المعاينة', shortEn: 'Visit' },
  { value: 'drawings', ar: 'إعداد الرسومات والمواصفات', en: 'Drawings and specifications', shortAr: 'الرسومات', shortEn: 'Drawings' },
  { value: 'negotiation', ar: 'إعداد عرض السعر والتفاوض', en: 'Quotation and negotiation', shortAr: 'عرض السعر', shortEn: 'Quotation' },
  { value: 'lost', ar: 'لم يتم التعاقد', en: 'Not contracted', shortAr: 'غير متعاقد', shortEn: 'Lost' },
  { value: 'contracted', ar: 'متعاقد', en: 'Contracted', shortAr: 'متعاقد', shortEn: 'Contracted' },
];

export function stageLabel(status: string, lang: Lang, short = false): string {
  const item = STAGE_OPTIONS.find((row) => row.value === status);
  if (!item) return status;
  if (short) return lang === 'ar' ? item.shortAr : item.shortEn;
  return lang === 'ar' ? item.ar : item.en;
}

const FOLLOW_UP_STATES: Array<{ value: string; ar: string; en: string }> = [
  { value: 'scheduled', ar: 'مجدولة', en: 'Scheduled' },
  { value: 'completed', ar: 'مكتملة', en: 'Completed' },
  { value: 'cancelled', ar: 'ملغاة', en: 'Cancelled' },
  { value: 'overdue', ar: 'متأخرة', en: 'Overdue' },
];

export function followUpStateLabel(state: string, lang: Lang): string {
  const item = FOLLOW_UP_STATES.find((row) => row.value === state);
  if (!item) return state;
  return lang === 'ar' ? item.ar : item.en;
}

const CUSTOMER_LIFECYCLES: Array<{ value: string; ar: string; en: string }> = [
  { value: 'potential', ar: 'محتمل', en: 'Potential' },
  { value: 'actual', ar: 'فعلي', en: 'Actual' },
  { value: 'not_converted', ar: 'غير محوّل', en: 'Not converted' },
];

export function customerLifecycleLabel(status: string, lang: Lang): string {
  const item = CUSTOMER_LIFECYCLES.find((row) => row.value === status);
  if (!item) return status;
  return lang === 'ar' ? item.ar : item.en;
}

const CAMPAIGN_STATUSES: Array<{ value: string; ar: string; en: string }> = [
  { value: 'draft', ar: 'مسودة', en: 'Draft' },
  { value: 'active', ar: 'نشطة', en: 'Active' },
  { value: 'paused', ar: 'متوقفة', en: 'Paused' },
  { value: 'completed', ar: 'مكتملة', en: 'Completed' },
];

export function campaignStatusLabel(status: string, lang: Lang): string {
  const item = CAMPAIGN_STATUSES.find((row) => row.value === status);
  if (!item) return status;
  return lang === 'ar' ? item.ar : item.en;
}

const CHANNELS: Array<{ value: string; ar: string; en: string }> = [
  { value: 'call', ar: 'مكالمة', en: 'Call' },
  { value: 'visit', ar: 'زيارة', en: 'Visit' },
  { value: 'whatsapp', ar: 'واتساب', en: 'WhatsApp' },
  { value: 'email', ar: 'بريد', en: 'Email' },
  { value: 'follow_up', ar: 'متابعة', en: 'Follow-up' },
];

export function channelLabel(channel: string | null | undefined, lang: Lang): string {
  if (!channel) return '—';
  const item = CHANNELS.find((row) => row.value === channel);
  if (!item) return channel;
  return lang === 'ar' ? item.ar : item.en;
}

export function channelOptions(lang: Lang): ComboboxOption[] {
  return CHANNELS.map((item) => ({ value: item.value, label: lang === 'ar' ? item.ar : item.en }));
}

export function channelIcon(channel: string | null | undefined): string {
  if (channel === 'call') return 'call';
  if (channel === 'visit') return 'location_on';
  if (channel === 'whatsapp') return 'chat';
  if (channel === 'email') return 'mail';
  return 'event_available';
}

export function lookupOptions(lookups: CrmLookup[], category: string, lang: Lang): SelectOption[] {
  return lookups
    .filter((item) => item.category === category)
    .map((item) => ({
      value: item.code,
      label: lang === 'ar' ? item.arName : item.enName,
    }));
}

export function lookupCombobox(lookups: CrmLookup[], category: string, lang: Lang): ComboboxOption[] {
  const fromApi = lookupOptions(
    lookups.filter((item) => item.isActive !== false),
    category,
    lang
  );
  const fallback = LOOKUP_FALLBACKS[category];
  const seenCodes = new Set(fromApi.map((item) => item.value));
  const seenLabels = new Set(fromApi.map((item) => item.label.trim().toLowerCase()));
  const extra = fallback
    ? Object.entries(fallback)
        .filter(([code, names]) => {
          const label = lang === 'ar' ? names.ar : names.en;
          return !seenCodes.has(code) && !seenLabels.has(label.trim().toLowerCase());
        })
        .map(([code, names]) => ({
          value: code,
          label: lang === 'ar' ? names.ar : names.en,
        }))
    : [];
  const merged = extra.length ? [...fromApi, ...extra] : fromApi;
  const counts = merged.reduce<Record<string, number>>((acc, item) => {
    const key = item.label.trim().toLowerCase();
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});
  return merged.map((item) =>
    counts[item.label.trim().toLowerCase()] > 1 ? { ...item, label: `${item.label} (${item.value})` } : item
  );
}

const LOOKUP_FALLBACKS: Record<string, Record<string, { ar: string; en: string }>> = {
  customer_classification: {
    individual: { ar: 'فرد', en: 'Individual' },
    company: { ar: 'شركة', en: 'Company' },
  },
  acquisition_source: {
    campaign: { ar: 'حملة إعلانية', en: 'Advertising campaign' },
    organic: { ar: 'عضوي', en: 'Organic' },
    referral: { ar: 'إحالة', en: 'Referral' },
    direct: { ar: 'مباشر', en: 'Direct' },
    other: { ar: 'أخرى', en: 'Other' },
  },
  unit_type: {
    villa: { ar: 'فيلا', en: 'Villa' },
    townhouse: { ar: 'تاون هاوس', en: 'Townhouse' },
    apartment: { ar: 'شقة', en: 'Apartment' },
    duplex: { ar: 'دوبلكس', en: 'Duplex' },
    office: { ar: 'مكتب', en: 'Office' },
    commercial: { ar: 'تجاري', en: 'Commercial' },
  },
  finishing_condition: {
    super_lux: { ar: 'سوبر لوكس', en: 'Super lux' },
    core: { ar: 'طوب أحمر', en: 'Core / red brick' },
    plaster: { ar: 'على المحارة', en: 'Plastered' },
    full_finish: { ar: 'تشطيب كامل', en: 'Fully finished' },
    semi_finished: { ar: 'نصف تشطيب', en: 'Semi-finished' },
  },
  campaign_platform: {
    meta: { ar: 'ميتا', en: 'Meta' },
    facebook: { ar: 'فيسبوك', en: 'Facebook' },
    instagram: { ar: 'إنستغرام', en: 'Instagram' },
    google: { ar: 'جوجل', en: 'Google' },
    unspecified: { ar: 'غير محدد', en: 'Unspecified' },
  },
};

export function CrmIcon({ name, className = 'text-[18px]' }: { name: string; className?: string }) {
  return (
    <span className={`material-symbols-outlined ${className}`} aria-hidden="true">
      {name}
    </span>
  );
}

export function lookupLabel(lookups: CrmLookup[], category: string, code: string | null | undefined, lang: Lang): string {
  if (!code) return tFor(lang)('غير محدد', 'Unspecified');
  const item = lookups.find((row) => row.category === category && row.code === code);
  const named = item ? (lang === 'ar' ? item.arName : item.enName) : '';
  if (named && named !== code && named.replaceAll('_', ' ') !== code.replaceAll('_', ' ') && named.toLowerCase() !== code.toLowerCase()) {
    return named;
  }
  const fallback = LOOKUP_FALLBACKS[category]?.[code] || LOOKUP_FALLBACKS[category]?.[code.toLowerCase()];
  if (fallback) return lang === 'ar' ? fallback.ar : fallback.en;
  if (code === 'unspecified' || code === 'unknown') return tFor(lang)('غير محدد', 'Unspecified');
  return named && named !== code ? named : humanizeCode(code, lang);
}

function humanizeCode(code: string, lang: Lang): string {
  const map: Record<string, { ar: string; en: string }> = {
    villa: { ar: 'فيلا', en: 'Villa' },
    townhouse: { ar: 'تاون هاوس', en: 'Townhouse' },
    apartment: { ar: 'شقة', en: 'Apartment' },
    duplex: { ar: 'دوبلكس', en: 'Duplex' },
    super_lux: { ar: 'سوبر لوكس', en: 'Super lux' },
    core: { ar: 'طوب أحمر', en: 'Core / red brick' },
    full_finish: { ar: 'تشطيب كامل', en: 'Fully finished' },
    meta: { ar: 'ميتا', en: 'Meta' },
    unspecified: { ar: 'غير محدد', en: 'Unspecified' },
    campaign: { ar: 'حملة إعلانية', en: 'Advertising campaign' },
  };
  const hit = map[code] || map[code.toLowerCase()];
  if (hit) return lang === 'ar' ? hit.ar : hit.en;
  return code.replaceAll('_', ' ');
}

export function isUuid(value: string | null | undefined): boolean {
  return Boolean(value && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value));
}

export function displayValue(value: string | null | undefined): string {
  if (!value || isUuid(value)) return '—';
  return value;
}

export function formatArea(value: string | number | null | undefined, lang: Lang): string {
  if (value == null || value === '') return '—';
  const raw = String(value).trim();
  const match = raw.match(/^(-?\d+)(?:\.(\d+))?$/);
  if (!match) return `${raw} ${lang === 'ar' ? 'م²' : 'm²'}`;
  const frac = (match[2] || '').replace(/0+$/, '');
  const shown = frac ? `${match[1]}.${frac}` : match[1];
  return `${shown} ${lang === 'ar' ? 'م²' : 'm²'}`;
}

export function formatPercent(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return '—';
  return `${Math.round(value * 1000) / 10}%`;
}

export function formatCrmMoney(value: unknown, lang: Lang): string {
  if (value == null || value === '') return '—';
  try {
    const money = moneyFromInput(String(value));
    const negative = money.startsWith('-');
    const raw = negative ? money.slice(1) : money;
    const [whole, frac = ''] = raw.split('.');
    const clipped = frac ? `${whole}.${`${frac}00`.slice(0, 2)}` : whole;
    const formatted = moneyFormat(negative && clipped !== '0' ? `-${clipped}` : clipped, lang === 'ar' ? 'ar-EG' : 'en-EG');
    return `${formatted} ${lang === 'ar' ? 'ج.م' : 'EGP'}`;
  } catch {
    return '—';
  }
}

export function assigneeName(items: CrmAssignee[], id: string | null | undefined, lang: Lang): string {
  if (!id) return '—';
  const item = items.find((row) => row.id === id);
  if (!item) return '—';
  return lang === 'ar' ? item.arName : item.enName;
}

export function assigneeOptions(items: CrmAssignee[], lang: Lang): ComboboxOption[] {
  return items.map((item) => ({
    value: item.id,
    label: lang === 'ar' ? item.arName : item.enName,
    hint: [
      lang === 'ar' ? item.departmentAr : item.departmentEn,
      lang === 'ar' ? item.roleAr : item.roleEn,
    ]
      .filter(Boolean)
      .join(' · '),
  }));
}

export function MetricCard({
  label,
  value,
  hint,
  tone,
  icon,
  iconTone = 'neutral',
  delta,
  subvalue,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: 'default' | 'danger' | 'success' | 'primary';
  icon?: string;
  iconTone?: 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'primary';
  delta?: ReactNode;
  subvalue?: ReactNode;
}) {
  const iconClass = {
    neutral: 'bg-surface-subtle border border-outline-variant text-on-surface-variant',
    info: 'bg-info-container text-on-info-container',
    success: 'bg-success-container text-on-success-container',
    warning: 'bg-warning-container text-on-warning-container',
    danger: 'bg-danger-container text-on-danger-container',
    primary: 'bg-primary-container text-on-primary-container',
  }[iconTone];
  const valueClass =
    tone === 'danger'
      ? 'text-danger'
      : tone === 'success'
        ? 'text-success'
        : tone === 'primary'
          ? 'text-primary'
          : 'text-on-surface';
  return (
    <article className="crm-metric">
      <div className="flex items-center justify-between gap-2">
        <p className="font-label text-label-sm text-on-surface-variant">{label}</p>
        {icon ? (
          <span className={`flex h-7 w-7 items-center justify-center rounded ${iconClass}`}>
            <CrmIcon name={icon} className="text-[16px]" />
          </span>
        ) : null}
      </div>
      <div className="flex items-baseline justify-between gap-2">
        <p className={`font-headline text-[22px] font-bold leading-7 tabular-nums ${valueClass}`} dir="ltr">
          {value}
        </p>
        {delta ? (
          <span className="rounded-full bg-success-container px-2 py-0.5 font-label text-[12px] text-on-success-container tabular-nums">
            {delta}
          </span>
        ) : subvalue ? (
          <span className="font-caption text-[12px] text-on-surface-variant">{subvalue}</span>
        ) : null}
      </div>
      {hint ? <p className="font-caption text-[12px] text-on-surface-variant">{hint}</p> : null}
    </article>
  );
}

export function ClassificationPill({ children, emphasis }: { children: ReactNode; emphasis?: boolean }) {
  return (
    <span
      className={`inline-flex rounded px-2 py-0.5 font-label text-label-sm ${
        emphasis ? 'bg-primary-container text-on-primary-container' : 'bg-surface-container text-on-surface'
      }`}
    >
      {children}
    </span>
  );
}

export function LifecycleBadge({ status, lang }: { status: string; lang: Lang }) {
  const tone =
    status === 'actual' ? 'success' : status === 'potential' ? 'info' : status === 'not_converted' ? 'warning' : 'neutral';
  const cls = {
    success: 'bg-success-container text-on-success-container',
    info: 'bg-info-container text-on-info-container',
    warning: 'bg-warning-container text-on-warning-container',
    neutral: 'bg-surface-container text-on-surface',
  }[tone];
  const dot = {
    success: 'bg-success',
    info: 'bg-info',
    warning: 'bg-warning',
    neutral: 'bg-on-surface-variant',
  }[tone];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-label text-label-sm ${cls}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} aria-hidden="true" />
      {customerLifecycleLabel(status, lang)}
    </span>
  );
}

export function FinishingBadge({ code, label }: { code: string | null | undefined; label: string }) {
  const tone = code === 'core' ? 'warning' : code === 'super_lux' ? 'success' : 'neutral';
  const cls = {
    warning: 'bg-warning-container text-on-warning-container',
    success: 'bg-success-container text-on-success-container',
    neutral: 'bg-surface-container text-on-surface',
  }[tone];
  return <span className={`inline-flex rounded-full px-2.5 py-0.5 font-label text-label-sm ${cls}`}>{label}</span>;
}

export function SectionHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h3 className="font-headline text-[18px] font-semibold text-on-surface">{title}</h3>
        {description ? <p className="mt-1 font-body text-body-sm text-on-surface-variant">{description}</p> : null}
      </div>
      {action}
    </header>
  );
}

export function FilterChip({
  label,
  active,
  onClick,
  onClear,
}: {
  label: string;
  active?: boolean;
  onClick?: () => void;
  onClear?: () => void;
}) {
  return (
    <button type="button" data-active={active ? 'true' : 'false'} className="crm-chip" onClick={onClick}>
      {label}
      {active && onClear ? (
        <span
          role="presentation"
          onClick={(event) => {
            event.stopPropagation();
            onClear();
          }}
        >
          <CrmIcon name="close" className="text-[14px]" />
        </span>
      ) : null}
    </button>
  );
}

export function ViewToggle({
  options,
  value,
  onChange,
}: {
  options: Array<{ id: string; label: string; icon: string }>;
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <div className="inline-flex rounded-md border border-outline-variant p-1">
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          className={`inline-flex h-8 items-center gap-1 rounded px-3 font-label text-label-sm ${
            value === option.id ? 'bg-surface text-primary shadow-sm' : 'text-on-surface-variant'
          }`}
          onClick={() => onChange(option.id)}
        >
          <CrmIcon name={option.icon} className="text-[16px]" />
          {option.label}
        </button>
      ))}
    </div>
  );
}

export const STAGE_DOT: Record<string, string> = {
  new: 'bg-on-surface-variant',
  visit: 'bg-info',
  drawings: 'bg-warning',
  negotiation: 'bg-primary',
  contracted: 'bg-success',
  lost: 'bg-danger',
};

export function TableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="overflow-hidden rounded-md border border-outline-variant bg-surface">
      <div className="grid grid-cols-4 gap-3 border-b border-outline-variant bg-surface-subtle px-4 py-3">
        <Skeleton className="h-3 w-20" />
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-3 w-16" />
        <Skeleton className="h-3 w-12" />
      </div>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="grid grid-cols-4 gap-3 border-t border-outline-variant px-4 py-3">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-4 w-16" />
        </div>
      ))}
    </div>
  );
}

export function MetricSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-6">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="crm-metric">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="mt-3 h-7 w-16" />
        </div>
      ))}
    </div>
  );
}

export function ChartSkeleton() {
  return (
    <div className="rounded-md border border-outline-variant bg-surface p-4">
      <Skeleton className="h-4 w-40" />
      <Skeleton className="mt-4 h-40 w-full" />
    </div>
  );
}

export function ListState({
  loading,
  error,
  empty,
  emptyText,
  filteredEmpty,
  onRetry,
  retryLabel,
  skeleton,
  children,
}: {
  loading: boolean;
  error: string | null;
  empty?: boolean;
  emptyText: string;
  filteredEmpty?: boolean;
  onRetry?: () => void;
  retryLabel?: string;
  skeleton?: ReactNode;
  children: ReactNode;
}) {
  if (loading && empty) return <>{skeleton || <TableSkeleton />}</>;
  if (error && empty) return <ErrorState message={error} className="p-3" onRetry={onRetry} retryLabel={retryLabel} />;
  if (empty) {
    return (
      <EmptyState
        message={filteredEmpty ? emptyText : emptyText}
        className="px-3"
      />
    );
  }
  return <>{children}</>;
}

export function Pager({
  total,
  limit,
  offset,
  onOffset,
  t,
}: {
  total: number;
  limit: number;
  offset: number;
  onOffset: (next: number) => void;
  t: Translate;
}) {
  if (total <= limit) return null;
  const start = total === 0 ? 0 : offset + 1;
  const end = Math.min(offset + limit, total);
  return (
    <Cluster className="justify-between px-1 py-2">
      <p className="font-body text-body-sm text-on-surface-variant" dir="ltr">
        {start}–{end} / {total}
      </p>
      <Cluster>
        <Button size="sm" variant="outline" disabled={offset <= 0} onClick={() => onOffset(Math.max(0, offset - limit))}>
          {t('السابق', 'Previous')}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={offset + limit >= total}
          onClick={() => onOffset(offset + limit)}
        >
          {t('التالي', 'Next')}
        </Button>
      </Cluster>
    </Cluster>
  );
}

export function AssigneeField({
  name,
  label,
  value,
  onChange,
  assignees,
  lang,
  required,
  hint,
  loading,
  error,
}: {
  name: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  assignees: CrmAssignee[];
  lang: Lang;
  required?: boolean;
  hint?: string;
  loading?: boolean;
  error?: string | null;
}) {
  const t = tFor(lang);
  const loadError = error
    ? t('تعذر تحميل الموظفين المؤهلين.', 'Unable to load eligible employees.')
    : undefined;
  const emptyHint =
    !error && !loading && assignees.length === 0
      ? t(
          'لا يوجد موظفون مؤهلون في نطاق صلاحياتك. الحساب الجذري والمستخدمون التجريبيون غير مدرجين.',
          'No eligible employees are available in your scope. Root and synthetic accounts are excluded.'
        )
      : hint;
  return (
    <ComboboxField
      name={name}
      label={label}
      required={required}
      optionalLabel={required ? undefined : t('اختياري', 'Optional')}
      value={value}
      onChange={onChange}
      placeholder={t('ابحث واختر الموظف', 'Search and select an employee')}
      searchPlaceholder={t('بحث بالاسم أو القسم', 'Search by name or department')}
      emptyText={
        loading
          ? t('جاري تحميل الموظفين المؤهلين...', 'Loading eligible employees...')
          : loadError || t('لا نتائج', 'No matches')
      }
      clearLabel={t('مسح الاختيار', 'Clear selection')}
      hint={emptyHint}
      error={loadError}
      loading={loading}
      disabled={Boolean(loading)}
      options={assigneeOptions(assignees, lang)}
    />
  );
}

export function PageIntro({
  title,
  description,
  actions,
  count,
}: {
  title: string;
  description: string;
  actions?: ReactNode;
  count?: string;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-headline text-[24px] font-bold leading-8 text-on-surface">{title}</h1>
          {count ? (
            <span className="rounded-full border border-outline-variant bg-surface px-3 py-0.5 font-label text-label-sm text-on-surface-variant tabular-nums">
              {count}
            </span>
          ) : null}
        </div>
        <p className="mt-1 font-body text-body-md text-on-surface-variant">{description}</p>
      </div>
      {actions}
    </div>
  );
}

export function FormSection({ title, meta, children }: { title: string; meta?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-2 border-b border-outline-variant pb-2">
        <h3 className="font-headline text-[15px] font-semibold text-on-surface">{title}</h3>
        {meta ? <span className="font-caption text-[12px] text-on-surface-variant">{meta}</span> : null}
      </div>
      {children}
    </section>
  );
}

export function confirmDiscard(dirty: boolean, t: Translate): boolean {
  if (!dirty) return true;
  return window.confirm(t('هناك تغييرات غير محفوظة. هل تريد الإغلاق؟', 'You have unsaved changes. Close anyway?'));
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onClose,
  danger,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onClose: () => void;
  danger?: boolean;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {cancelLabel}
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p className="font-body text-body-md text-on-surface">{message}</p>
    </Dialog>
  );
}
