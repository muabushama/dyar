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
  const id = window.setTimeout(run, 0);
  return () => window.clearTimeout(id);
}

export const STAGE_OPTIONS: Array<{ value: string; ar: string; en: string }> = [
  { value: 'new', ar: 'طلب جديد', en: 'New request' },
  { value: 'visit', ar: 'جاري التواصل والمتابعة / المعاينة', en: 'Contact and site visit' },
  { value: 'drawings', ar: 'إعداد الرسومات والمواصفات', en: 'Drawings and specifications' },
  { value: 'negotiation', ar: 'إعداد عرض السعر والتفاوض', en: 'Quotation and negotiation' },
  { value: 'lost', ar: 'لم يتم التعاقد', en: 'Not contracted' },
  { value: 'contracted', ar: 'متعاقد', en: 'Contracted' },
];

export function stageLabel(status: string, lang: Lang): string {
  const item = STAGE_OPTIONS.find((row) => row.value === status);
  if (!item) return status;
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

export function lookupOptions(lookups: CrmLookup[], category: string, lang: Lang): SelectOption[] {
  return lookups
    .filter((item) => item.category === category)
    .map((item) => ({
      value: item.code,
      label: lang === 'ar' ? item.arName : item.enName,
    }));
}

export function lookupCombobox(lookups: CrmLookup[], category: string, lang: Lang): ComboboxOption[] {
  return lookupOptions(lookups, category, lang);
}

const LOOKUP_FALLBACKS: Record<string, Record<string, { ar: string; en: string }>> = {
  acquisition_source: {
    campaign: { ar: 'حملة إعلانية', en: 'Advertising campaign' },
  },
  unit_type: {
    villa: { ar: 'فيلا', en: 'Villa' },
    apartment: { ar: 'شقة', en: 'Apartment' },
  },
  finishing_condition: {
    super_lux: { ar: 'سوبر لوكس', en: 'Super lux' },
    core: { ar: 'كور', en: 'Core' },
  },
};

export function lookupLabel(lookups: CrmLookup[], category: string, code: string | null | undefined, lang: Lang): string {
  if (!code) return '—';
  const item = lookups.find((row) => row.category === category && row.code === code);
  const named = item ? (lang === 'ar' ? item.arName : item.enName) : '';
  if (named && named !== code && named.replaceAll('_', ' ') !== code.replaceAll('_', ' ')) return named;
  const fallback = LOOKUP_FALLBACKS[category]?.[code];
  if (fallback) return lang === 'ar' ? fallback.ar : fallback.en;
  return named || code;
}

export function isUuid(value: string | null | undefined): boolean {
  return Boolean(value && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value));
}

export function displayValue(value: string | null | undefined): string {
  if (!value || isUuid(value)) return '—';
  return value;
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
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: 'default' | 'danger' | 'success';
}) {
  return (
    <article className="crm-metric">
      <p className="font-label text-label-sm text-on-surface-variant">{label}</p>
      <p
        className={`mt-2 font-headline text-[22px] font-bold leading-7 tabular-nums ${
          tone === 'danger' ? 'text-danger' : tone === 'success' ? 'text-success' : 'text-on-surface'
        }`}
        dir="ltr"
      >
        {value}
      </p>
      {hint ? <p className="mt-1 font-body text-body-sm text-on-surface-variant">{hint}</p> : null}
    </article>
  );
}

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
}: {
  name: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  assignees: CrmAssignee[];
  lang: Lang;
  required?: boolean;
  hint?: string;
}) {
  const t = tFor(lang);
  if (assignees.length === 0) {
    return (
      <p className="font-body text-body-sm text-on-surface-variant">
        {t('لا يوجد موظفون مؤهلون في نطاق صلاحياتك.', 'No eligible employees are available in your scope.')}
      </p>
    );
  }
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
      emptyText={t('لا نتائج', 'No matches')}
      clearLabel={t('مسح الاختيار', 'Clear selection')}
      hint={hint}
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
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-headline text-[24px] font-bold leading-8 text-on-surface">{title}</h2>
          {count ? (
            <span className="rounded-full border border-outline-variant bg-surface px-2.5 py-0.5 font-label text-label-sm text-on-surface-variant tabular-nums">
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

export function FormSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h3 className="border-b border-outline-variant pb-2 font-headline text-[15px] font-semibold text-on-surface">{title}</h3>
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
