'use client';

import type { ReactNode } from 'react';
import {
  Button,
  Cluster,
  ComboboxField,
  EmptyState,
  ErrorState,
  Skeleton,
  type ComboboxOption,
  type SelectOption,
} from '@/components/ui';
import type { CrmAssignee, CrmLookup } from '@/lib/crm-api';
import type { Lang } from '@/lib/dyar-types';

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

export function ListState({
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
  children: ReactNode;
}) {
  if (loading) {
    return (
      <div className="flex flex-col gap-2 p-3">
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-2/3" />
      </div>
    );
  }
  if (error) return <ErrorState message={error} className="p-3" />;
  if (empty) return <EmptyState message={emptyText} className="px-3" />;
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
      <p className="font-body text-body-sm text-on-surface-variant">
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
      hint={hint}
      options={assigneeOptions(assignees, lang)}
    />
  );
}

export function PageIntro({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h2 className="font-headline text-title-lg text-primary">{title}</h2>
        <p className="mt-1 font-body text-body-sm text-on-surface-variant">{description}</p>
      </div>
      {actions}
    </div>
  );
}

export function confirmDiscard(dirty: boolean, t: Translate): boolean {
  if (!dirty) return true;
  return window.confirm(t('هناك تغييرات غير محفوظة. هل تريد الإغلاق؟', 'You have unsaved changes. Close anyway?'));
}
