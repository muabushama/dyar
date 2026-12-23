'use client';

import type { ReactNode } from 'react';
import {
  Button,
  Cluster,
  EmptyState,
  ErrorState,
  SelectField,
  Skeleton,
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
  { value: 'new', ar: 'جديد', en: 'New' },
  { value: 'visit', ar: 'زيارة', en: 'Visit' },
  { value: 'drawings', ar: 'رسومات', en: 'Drawings' },
  { value: 'negotiation', ar: 'تفاوض', en: 'Negotiation' },
  { value: 'lost', ar: 'ضائع', en: 'Lost' },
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

export function assigneeOptions(items: CrmAssignee[], lang: Lang): SelectOption[] {
  return items.map((item) => ({
    value: item.id,
    label: lang === 'ar' ? item.arName : item.enName,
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
        {t('لا يوجد مستخدمون يمكن إسنادهم في نطاقك.', 'No assignable users in your CRM scope.')}
      </p>
    );
  }
  return (
    <SelectField
      name={name}
      label={label}
      required={required}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder={t('اختر المسؤول', 'Select assignee')}
      hint={hint}
      options={assigneeOptions(assignees, lang)}
    />
  );
}
