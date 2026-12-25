'use client';

import type { QuotesTab } from '@/lib/nav/routes';
import { confirmDiscard, CrmIcon, MetricCard, PageIntro, later, tFor } from '@/components/screens/crm/crm-ui';
import { TechPager, TechToolbar, useDebouncedSearch } from '@/components/screens/tech/tech-ui';

export { confirmDiscard, CrmIcon, MetricCard, PageIntro, later, tFor, TechPager, TechToolbar, useDebouncedSearch };

export const QUOTES_TABS: Array<{ id: QuotesTab; ar: string; en: string }> = [
  { id: 'overview', ar: 'نظرة عامة', en: 'Overview' },
  { id: 'requests', ar: 'طلبات التسعير', en: 'Pricing Requests' },
  { id: 'pricing', ar: 'إعداد التسعير', en: 'Pricing Workspace' },
  { id: 'quotations', ar: 'عروض الأسعار', en: 'Quotations' },
  { id: 'contracts', ar: 'العقود', en: 'Contracts' },
  { id: 'addenda', ar: 'الملاحق والدفعات', en: 'Addenda & Payment Schedules' },
];
