'use client';

import React from 'react';
import {
  LayoutDashboard,
  TrendingUp,
  Compass,
  BadgeCheck,
  Smartphone,
  Building2,
  Presentation,
  ShoppingCart,
  Warehouse,
  HardHat,
  Landmark,
  Users,
  BarChart3,
  CalendarDays,
  Settings,
  FileText,
  Banknote,
  Clock,
  Receipt,
  UserCheck,
  ClipboardList,
  Gauge,
} from 'lucide-react';

const ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  dashboard: LayoutDashboard,
  trending_up: TrendingUp,
  architecture: Compass,
  verified: BadgeCheck,
  smartphone: Smartphone,
  apartment: Building2,
  co_present: Presentation,
  shopping_cart: ShoppingCart,
  warehouse: Warehouse,
  engineering: HardHat,
  account_balance: Landmark,
  groups: Users,
  analytics: BarChart3,
  calendar_month: CalendarDays,
  settings: Settings,
  contract: FileText,
  request_quote: FileText,
  payments: Banknote,
  pending_actions: Clock,
  receipt_long: Receipt,
  how_to_reg: UserCheck,
  assignment: ClipboardList,
  speed: Gauge,
};

export function DyarIcon({ name, className = 'w-5 h-5' }: { name: string; className?: string }) {
  const Icon = ICON_MAP[name] || LayoutDashboard;
  return <Icon className={className} aria-hidden="true" />;
}
