export const BUSINESS_TZ = 'Africa/Cairo';
export const CORE_VALUES_VERSION = 'v1-2027';

export const CORE_VALUE_KEYS = [
  'passion',
  'creativity',
  'customer',
  'ownership',
  'integrity',
] as const;

export type CoreValueKey = (typeof CORE_VALUE_KEYS)[number];

export type CoreValueItem = {
  key: CoreValueKey;
  index: number;
  enTitle: string;
  enSubtitle: string;
  arTitle: string;
  arSubtitle: string;
};

export const CORE_VALUES: CoreValueItem[] = [
  {
    key: 'passion',
    index: 1,
    enTitle: 'Passion for Excellence',
    enSubtitle: 'Quality without compromise',
    arTitle: 'شغف بالتميّز',
    arSubtitle: 'جودة بلا تنازل',
  },
  {
    key: 'creativity',
    index: 2,
    enTitle: 'Creativity & Innovation',
    enSubtitle: 'Beyond conventional design',
    arTitle: 'الإبداع والابتكار',
    arSubtitle: 'ما وراء التصميم التقليدي',
  },
  {
    key: 'customer',
    index: 3,
    enTitle: 'Customer Centricity',
    enSubtitle: 'Clients at the heart of our business',
    arTitle: 'التركيز على العميل',
    arSubtitle: 'عملاؤنا في قلب أعمالنا',
  },
  {
    key: 'ownership',
    index: 4,
    enTitle: 'Ownership & Accountability',
    enSubtitle: 'Responsibility from concept to completion',
    arTitle: 'الملكية والمساءلة',
    arSubtitle: 'مسؤولية من الفكرة حتى الإنجاز',
  },
  {
    key: 'integrity',
    index: 5,
    enTitle: 'Integrity',
    enSubtitle: 'Trust in every commitment',
    arTitle: 'النزاهة',
    arSubtitle: 'ثقة في كل التزام',
  },
];

export function cairoBusinessDate(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: BUSINESS_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function isCoreValuesExemptPath(path: string): boolean {
  const base = String(path || '').split('?')[0];
  return (
    base === '/api/auth/login' ||
    base === '/api/auth/logout' ||
    base === '/api/auth/me' ||
    base === '/api/auth/forgot-password' ||
    base === '/api/auth/reset-password' ||
    base === '/api/auth/change-password' ||
    base === '/api/auth/core-values/acknowledge'
  );
}

export function sameValueKeys(keys: string[]): boolean {
  if (keys.length !== CORE_VALUE_KEYS.length) return false;
  const unique = new Set(keys);
  return CORE_VALUE_KEYS.every((key) => unique.has(key));
}
