'use client';

import type { QuotesTab } from '@/lib/nav/routes';
import { moneyFormat, quantityFormat } from '@/lib/money';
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

const ACTIVITY_LABELS: Record<string, { ar: string; en: string }> = {
  created: { ar: 'تم إنشاء طلب التسعير', en: 'Pricing request created' },
  assigned: { ar: 'تم إسناد طلب التسعير', en: 'Pricing request assigned' },
  started: { ar: 'بدأ إعداد التسعير', en: 'Pricing started' },
  submitted: { ar: 'أُرسل للاعتماد الداخلي', en: 'Submitted for approval' },
  approved: { ar: 'تم الاعتماد', en: 'Approved' },
  accepted: { ar: 'سجّل العميل قبول العرض', en: 'Customer accepted the quotation' },
  confirmed: { ar: 'تم تأكيد العقد وتسليمه للتنفيذ', en: 'Contract confirmed and handed off' },
  handed_off: { ar: 'وصلت مقايسة معتمدة فنياً', en: 'Approved BOQ received from Technical Office' },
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

export function egpDisplay(value: unknown, lang: 'ar' | 'en', opts?: { hidden?: boolean; unit?: boolean }) {
  if (opts?.hidden) return lang === 'ar' ? 'غير مصرح' : 'Unauthorized';
  if (value === null || value === undefined || value === '') return lang === 'ar' ? 'غير متاح' : 'Unavailable';
  try {
    const formatted = moneyFormat(value as string, lang === 'ar' ? 'ar' : 'en', 2);
    return opts?.unit === false ? formatted : `${formatted} ${lang === 'ar' ? 'ج.م' : 'EGP'}`;
  } catch {
    return String(value);
  }
}

export function qtyDisplay(value: unknown) {
  return quantityFormat(value);
}

export function quotesDate(iso: unknown, lang: 'ar' | 'en') {
  const raw = String(iso || '').trim();
  if (!raw) return '—';
  const normalized = raw
    .replace(' ', 'T')
    .replace(/([+-]\d{2})$/, '$1:00')
    .replace(/(\.\d{3})\d+/, '$1');
  const parsed = new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T00:00:00` : normalized);
  if (Number.isNaN(parsed.getTime())) return '—';
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(parsed);
}

export function activityLabel(value: unknown, lang: 'ar' | 'en') {
  const key = String(value || '').trim().toLowerCase();
  const mapped = ACTIVITY_LABELS[key];
  if (!mapped) return statusLabel(key, lang);
  return lang === 'ar' ? mapped.ar : mapped.en;
}

export function quotesCellValue(row: Record<string, unknown>, key: string, lang: 'ar' | 'en') {
  const value = row[key];
  if (MONEY_KEYS.has(key)) return egpDisplay(value, lang);
  if (key === 'quantity' || key === 'boq_revision') return qtyDisplay(value);
  if (key.endsWith('_at') || key.endsWith('_on') || key === 'valid_until') return quotesDate(value, lang);
  if (key === 'status' || key === 'priority' || key === 'event_type') return statusLabel(value, lang);
  return value == null || value === '' ? '—' : String(value);
}

export const WORKFLOW_STEPS: Array<{ id: string; ar: string; en: string }> = [
  { id: 'boq', ar: 'مقايسة معتمدة', en: 'Approved BOQ' },
  { id: 'request', ar: 'طلب تسعير', en: 'Pricing request' },
  { id: 'draft', ar: 'مسودة تسعير', en: 'Pricing draft' },
  { id: 'pricing_ok', ar: 'اعتماد التسعير', en: 'Pricing approval' },
  { id: 'quote_draft', ar: 'مسودة عرض', en: 'Quotation draft' },
  { id: 'quote_ok', ar: 'اعتماد تجاري', en: 'Commercial approval' },
  { id: 'accepted', ar: 'قبول العميل', en: 'Customer acceptance' },
  { id: 'contract_prep', ar: 'تجهيز العقد', en: 'Contract preparation' },
  { id: 'contract_ok', ar: 'تأكيد العقد', en: 'Contract confirmation' },
  { id: 'planning', ar: 'تخطيط المشروع', en: 'Project planning' },
];

export function QuotesWorkflow({
  lang,
  currentId,
  missing,
  nextAction,
  blockedReason,
}: {
  lang: 'ar' | 'en';
  currentId: string;
  missing?: string[];
  nextAction?: string;
  blockedReason?: string;
}) {
  const t = tFor(lang);
  const idx = Math.max(0, WORKFLOW_STEPS.findIndex((step) => step.id === currentId));
  return (
    <section className="quotes-flow" aria-label={t('مسار العمل التجاري', 'Commercial workflow')}>
      <ol>
        {WORKFLOW_STEPS.map((step, i) => (
          <li key={step.id} data-state={i < idx ? 'done' : i === idx ? 'current' : 'todo'}>
            <span>{i + 1}</span>
            {lang === 'ar' ? step.ar : step.en}
          </li>
        ))}
      </ol>
      <div className="quotes-flow-meta">
        {nextAction ? <p><strong>{t('الإجراء التالي', 'Next step')}:</strong> {nextAction}</p> : null}
        {blockedReason ? <p className="quotes-flow-block">{blockedReason}</p> : null}
        {missing?.length ? (
          <p>
            <strong>{t('ناقص', 'Missing')}:</strong> {missing.join(lang === 'ar' ? '، ' : ', ')}
          </p>
        ) : null}
      </div>
    </section>
  );
}

export const QUOTES_TABS: Array<{ id: QuotesTab; ar: string; en: string }> = [
  { id: 'overview', ar: 'نظرة عامة', en: 'Overview' },
  { id: 'requests', ar: 'طلبات التسعير', en: 'Pricing Requests' },
  { id: 'pricing', ar: 'إعداد التسعير', en: 'Pricing Workspace' },
  { id: 'quotations', ar: 'عروض الأسعار', en: 'Quotations' },
  { id: 'contracts', ar: 'العقود', en: 'Contracts' },
  { id: 'addenda', ar: 'الملاحق والدفعات', en: 'Addenda & Payment Schedules' },
];
