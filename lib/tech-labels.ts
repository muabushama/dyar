import type { Lang } from '@/lib/dyar-types';

type Pair = { ar: string; en: string };

function pick(map: Record<string, Pair>, code: string | null | undefined, lang: Lang): string {
  if (!code) return '—';
  const hit = map[code] || map[code.toLowerCase()];
  if (hit) return lang === 'ar' ? hit.ar : hit.en;
  return code.replaceAll('_', ' ');
}

const SURVEY: Record<string, Pair> = {
  pending_approval: { ar: 'بانتظار الاعتماد', en: 'Awaiting approval' },
  pending: { ar: 'معلّقة', en: 'Pending' },
  proposed: { ar: 'مقترحة', en: 'Proposed' },
  scheduled: { ar: 'مجدولة ومعتمدة', en: 'Scheduled' },
  completed: { ar: 'مكتملة', en: 'Completed' },
  cancelled: { ar: 'ملغاة', en: 'Cancelled' },
  approved: { ar: 'معتمدة', en: 'Approved' },
};

const DRAWING: Record<string, Pair> = {
  draft: { ar: 'مسودة', en: 'Draft' },
  pending: { ar: 'معلّقة', en: 'Pending' },
  in_review: { ar: 'قيد المراجعة', en: 'In review' },
  revision_requested: { ar: 'مطلوب تعديل', en: 'Revision requested' },
  approved: { ar: 'معتمدة', en: 'Approved' },
  issued: { ar: 'صادرة', en: 'Issued' },
};

const BOQ: Record<string, Pair> = {
  draft: { ar: 'مسودة', en: 'Draft' },
  in_review: { ar: 'قيد المراجعة', en: 'In review' },
  approved: { ar: 'معتمدة فنياً', en: 'Technically approved' },
  handed_off: { ar: 'مُسلَّمة للتسعير', en: 'Handed off' },
};

const REQUIREMENT: Record<string, Pair> = {
  draft: { ar: 'غير مكتمل', en: 'Incomplete' },
  confirmed: { ar: 'مؤكد', en: 'Confirmed' },
  cancelled: { ar: 'ملغى', en: 'Cancelled' },
};

const COMMERCIAL: Record<string, Pair> = {
  preliminary: { ar: 'تمهيدي', en: 'Preliminary' },
  contracted: { ar: 'متعاقد', en: 'Contracted' },
};

const KIND: Record<string, Pair> = {
  '2d': { ar: 'ثنائي الأبعاد', en: '2D' },
  '3d': { ar: 'ثلاثي الأبعاد', en: '3D' },
};

const REQUEST_SOURCE: Record<string, Pair> = {
  technical_office: { ar: 'المكتب الفني', en: 'Technical office' },
  crm: { ar: 'المبيعات', en: 'Sales' },
  sales: { ar: 'المبيعات', en: 'Sales' },
};

const ROOM: Record<string, Pair> = {
  living: { ar: 'معيشة', en: 'Living' },
  bedroom: { ar: 'غرفة نوم', en: 'Bedroom' },
  kitchen: { ar: 'مطبخ', en: 'Kitchen' },
  bathroom: { ar: 'حمام', en: 'Bathroom' },
  dining: { ar: 'سفرة', en: 'Dining' },
  reception: { ar: 'استقبال', en: 'Reception' },
};

export function surveyStatusLabel(code: string | null | undefined, lang: Lang) {
  return pick(SURVEY, code, lang);
}
export function drawingStatusLabel(code: string | null | undefined, lang: Lang) {
  return pick(DRAWING, code, lang);
}
export function boqStatusLabel(code: string | null | undefined, lang: Lang) {
  return pick(BOQ, code, lang);
}
export function requirementStatusLabel(code: string | null | undefined, lang: Lang) {
  return pick(REQUIREMENT, code, lang);
}
export function commercialStatusLabel(code: string | null | undefined, lang: Lang) {
  return pick(COMMERCIAL, code, lang);
}
export function drawingKindLabel(code: string | null | undefined, lang: Lang) {
  return pick(KIND, code, lang);
}
export function roomTypeLabel(code: string | null | undefined, lang: Lang) {
  return pick(ROOM, code, lang);
}
export function requestSourceLabel(code: string | null | undefined, lang: Lang) {
  return pick(REQUEST_SOURCE, code, lang);
}

export function statusTone(code: string | null | undefined): 'neutral' | 'success' | 'warning' | 'danger' | 'info' {
  if (code === 'completed' || code === 'approved' || code === 'handed_off' || code === 'confirmed' || code === 'issued') {
    return 'success';
  }
  if (code === 'pending_approval' || code === 'proposed' || code === 'in_review' || code === 'draft') return 'warning';
  if (code === 'cancelled' || code === 'revision_requested') return 'danger';
  if (code === 'scheduled' || code === 'pending') return 'info';
  return 'neutral';
}

export function formatQuantity(value: string | null | undefined, uom?: string | null): string {
  if (value == null || value === '') return '—';
  const trimmed = String(value).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
  return uom ? `${trimmed} ${uom}` : trimmed;
}

export function formatQuantityTotals(rows: Array<{ uom: string; quantity: string }>, lang: Lang): string {
  if (!rows.length) return lang === 'ar' ? 'لا كميات' : 'No quantities';
  return rows.map((row) => formatQuantity(row.quantity, row.uom)).join(lang === 'ar' ? ' · ' : ' · ');
}
