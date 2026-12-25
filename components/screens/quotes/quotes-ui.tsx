'use client';

import type { QuotesTab } from '@/lib/nav/routes';
import { moneyFormat } from '@/lib/money';
import { confirmDiscard, CrmIcon, MetricCard, PageIntro, later, tFor } from '@/components/screens/crm/crm-ui';
import { TechPager, TechToolbar, useDebouncedSearch } from '@/components/screens/tech/tech-ui';

export { confirmDiscard, CrmIcon, MetricCard, PageIntro, later, tFor, TechPager, TechToolbar, useDebouncedSearch };

export const STATUS_LABELS: Record<string, { ar: string; en: string; tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'info' }> = {
  pending: { ar: 'جديد', en: 'New', tone: 'info' },
  assigned: { ar: 'مسند', en: 'Assigned', tone: 'warning' },
  in_progress: { ar: 'قيد التسعير', en: 'In pricing', tone: 'warning' },
  completed: { ar: 'مكتمل', en: 'Completed', tone: 'success' },
  draft: { ar: 'مسودة', en: 'Draft', tone: 'neutral' },
  pending_approval: { ar: 'بانتظار الاعتماد', en: 'Pending approval', tone: 'warning' },
  approved: { ar: 'معتمد', en: 'Approved', tone: 'success' },
  sent: { ar: 'مُرسل', en: 'Sent', tone: 'info' },
  negotiation: { ar: 'تفاوض', en: 'Negotiation', tone: 'warning' },
  accepted: { ar: 'مقبول', en: 'Accepted', tone: 'success' },
  rejected: { ar: 'مرفوض', en: 'Rejected', tone: 'danger' },
  expired: { ar: 'منتهٍ', en: 'Expired', tone: 'danger' },
  superseded: { ar: 'مستبدل', en: 'Superseded', tone: 'neutral' },
  confirmed: { ar: 'مؤكد', en: 'Confirmed', tone: 'success' },
  signed: { ar: 'موقع', en: 'Signed', tone: 'success' },
  low: { ar: 'منخفضة', en: 'Low' },
  normal: { ar: 'عادية', en: 'Normal' },
  high: { ar: 'مرتفعة', en: 'High', tone: 'warning' },
  urgent: { ar: 'عاجلة', en: 'Urgent', tone: 'danger' },
};

export function statusLabel(value: unknown, lang: 'ar' | 'en') {
  const key = String(value || '').trim();
  const mapped = STATUS_LABELS[key];
  if (!mapped) return key || '—';
  return lang === 'ar' ? mapped.ar : mapped.en;
}

const MONEY_KEYS = new Set([
  'selling_total',
  'selling_amount',
  'contractual_amount',
  'revised_amount',
  'additions',
  'deductions',
  'net_change',
]);

export function quotesCellValue(row: Record<string, unknown>, key: string, lang: 'ar' | 'en') {
  const value = row[key];
  if (MONEY_KEYS.has(key) && (typeof value === 'string' || typeof value === 'number')) {
    try {
      return moneyFormat(value, lang === 'ar' ? 'ar' : 'en');
    } catch {
      return String(value);
    }
  }
  return String(value ?? '—');
}

export const QUOTES_TABS: Array<{ id: QuotesTab; ar: string; en: string }> = [
  { id: 'overview', ar: 'نظرة عامة', en: 'Overview' },
  { id: 'requests', ar: 'طلبات التسعير', en: 'Pricing Requests' },
  { id: 'pricing', ar: 'إعداد التسعير', en: 'Pricing Workspace' },
  { id: 'quotations', ar: 'عروض الأسعار', en: 'Quotations' },
  { id: 'contracts', ar: 'العقود', en: 'Contracts' },
  { id: 'addenda', ar: 'الملاحق والدفعات', en: 'Addenda & Payment Schedules' },
];
