---
name: "DYAR — Enterprise ERP & CRM Design System"
description: "A mature, desktop-first Arabic RTL & English LTR enterprise SaaS design system for DYAR construction, interior finishing, and real estate services."
---

## Overview

DYAR is an operational enterprise ERP & CRM platform built for daily use by sales teams, project managers, site engineers, and executives in an Egyptian construction, interior finishing, and real estate services company.

- **Brand Personality:** Authoritative, structured, reliable, and financially precise.
- **Design Style:** **Corporate / Modern** enterprise SaaS — inspired by the clarity and speed of Linear, Attio, and Stripe Dashboard, tailored to Arabic RTL workflows.
- **Core Principles:** Spacious yet information-dense; restrained shadows; crisp 1px borders (`#E4E7EC`); zero decorative clutter, zero glassmorphism, zero giant marketing headings.

### Do's and Don'ts

- **Do** set `dir="rtl"` and `lang="ar"` on `<html>` for all primary Arabic screens, and support `dir="ltr"` with `lang="en"` for English equivalents.
- **Do** use `tabular-nums` and `dir="ltr"` (or `unicode-bidi: plaintext`) on phone numbers, currency values (`ج.م`), dates, and reference codes so digits never reverse in RTL.
- **Do** use Material Symbols Outlined (`material-symbols-outlined`) for UI icons at uniform stroke weight.
- **Don't** use heavy black outlines, plain unstyled HTML controls, tiny inline action buttons, overly decorative gradients, `backdrop-blur` / glassmorphism, or raw database UUIDs.
- **Don't** require employees to enter the same personal name or address in both Arabic and English.

---

## Colors

The palette pairs DYAR's deep corporate red (`#C8102E`) and dark slate-charcoal navigation sidebar (`#17191F`) with a cool neutral application canvas (`#F5F6F8`) and crisp white surfaces (`#FFFFFF`).

- **Primary (`#C8102E`):** Reserved for primary CTAs, active navigation indicators, key focus rings, and brand accents.
- **Dark Sidebar (`#17191F`):** High-contrast persistent navigation rail anchoring the application shell.
- **Semantic Statuses:** Green (`#067647`) for converted/completed states, Amber (`#B54708`) for pending/attention states, Blue (`#175CD3`) for informational/in-progress states, and Red (`#B42318`) for overdue/destructive/critical states.

```yaml
colors:
  primary: "#C8102E"
  on-primary: "#FFFFFF"
  primary-hover: "#92001C"
  primary-container: "#FFEDEB"
  on-primary-container: "#680011"
  sidebar: "#17191F"
  on-sidebar: "#FFFFFF"
  sidebar-muted: "#98A2B3"
  sidebar-hover: "#22252E"
  sidebar-active: "#2D161B"
  sidebar-border: "#2A2D37"
  background: "#F5F6F8"
  on-background: "#182230"
  surface: "#FFFFFF"
  on-surface: "#182230"
  surface-subtle: "#F9FAFB"
  on-surface-subtle: "#475467"
  surface-muted: "#F2F4F7"
  on-surface-muted: "#344054"
  border: "#E4E7EC"
  border-strong: "#D0D5DD"
  text-primary: "#182230"
  text-secondary: "#667085"
  text-muted: "#98A2B3"
  success: "#067647"
  on-success: "#FFFFFF"
  success-container: "#ECFDF3"
  on-success-container: "#067647"
  warning: "#B54708"
  on-warning: "#FFFFFF"
  warning-container: "#FFFAEB"
  on-warning-container: "#B54708"
  info: "#175CD3"
  on-info: "#FFFFFF"
  info-container: "#EFF8FF"
  on-info-container: "#175CD3"
  danger: "#B42318"
  on-danger: "#FFFFFF"
  danger-container: "#FEF3F2"
  on-danger-container: "#B42318"
```

---

## Typography

Arabic is the primary language using **IBM Plex Sans Arabic**, paired with **Inter** for English interfaces, Latin identifiers, currency figures, and numeric metrics.

- **Hierarchy:** Clear separation between page titles (`headline-lg`), section headers (`headline-md`), card titles (`headline-sm`), KPI figures (`metric-lg`, `metric-md`), table/body copy (`body-md`, `body-sm`), and form/badge labels (`label-lg`, `label-md`, `label-sm`).
- **Numeric Precision:** Apply `tabular-nums` to all KPI counters, table columns, monetary amounts (`ج.م`), percentages, and dates.

```yaml
typography:
  metric-lg:
    fontFamily: "IBM Plex Sans Arabic"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 36px
    letterSpacing: -0.25px
  metric-md:
    fontFamily: "IBM Plex Sans Arabic"
    fontSize: 22px
    fontWeight: 700
    lineHeight: 28px
    letterSpacing: -0.2px
  headline-lg:
    fontFamily: "IBM Plex Sans Arabic"
    fontSize: 24px
    fontWeight: 700
    lineHeight: 32px
    letterSpacing: -0.2px
  headline-md:
    fontFamily: "IBM Plex Sans Arabic"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 26px
    letterSpacing: 0px
  headline-sm:
    fontFamily: "IBM Plex Sans Arabic"
    fontSize: 15px
    fontWeight: 600
    lineHeight: 22px
    letterSpacing: 0px
  body-lg:
    fontFamily: "IBM Plex Sans Arabic"
    fontSize: 15px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-md:
    fontFamily: "IBM Plex Sans Arabic"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "IBM Plex Sans Arabic"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0px
  label-lg:
    fontFamily: "IBM Plex Sans Arabic"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0px
  label-md:
    fontFamily: "IBM Plex Sans Arabic"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0px
  label-sm:
    fontFamily: "IBM Plex Sans Arabic"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0px
  caption:
    fontFamily: "IBM Plex Sans Arabic"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0px
  mono-sm:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0px
```

---

## Layout & Spacing

A strict **8px spacing system** (with a `4px` micro-step) governs all padding, gaps, and layout grids.

- **Application Shell:** Persistent right-side dark sidebar (`260px` expanded, `72px` collapsed) in RTL (`#17191F`), sticky global top bar (`64px` height, `#FFFFFF` with `1px` bottom border `#E4E7EC`), optional CRM secondary tab navigation (`48px` height), and fluid main workspace (`#F5F6F8`) with `24px` page padding on desktop (`1440px`), `20px` on laptop (`1280px`), and `16px` on tablet/mobile (`768px` / `390px`).
- **Grid System:** 12-column CSS Grid with `16px` or `24px` gutters. KPI rows use 6-column or 3-column equal-height grids; analytical workspaces use 8/4 or 7/5 asymmetric splits.
- **Responsive Behavior:** Collapse multi-column grids to 2 columns on tablet (`768px`) and 1 column on mobile (`390px`); move the persistent sidebar into a slide-over drawer on tablet/mobile; wrap data tables in horizontally scrollable containers with sticky primary identifier columns.

```yaml
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
  2xl: 32px
  3xl: 48px
```

---

## Elevation & Depth

Depth is communicated through **tonal contrast and crisp 1px borders (`#E4E7EC`)** rather than heavy drop shadows.

- **Level 0 (Canvas):** `#F5F6F8` application background.
- **Level 1 (Cards & Tables):** `#FFFFFF` surface with `1px solid #E4E7EC` and `shadow-xs` (`0 1px 2px rgba(16, 24, 40, 0.04)`).
- **Level 2 (Popovers, Dropdowns, Tooltips):** `#FFFFFF` surface with `1px solid #E4E7EC` and `shadow-md` (`0 4px 12px rgba(16, 24, 40, 0.08)`).
- **Level 3 (Drawers & Confirmation Dialogs):** `#FFFFFF` surface with `shadow-xl` (`0 20px 24px -4px rgba(16, 24, 40, 0.10)`) over a dark scrim (`rgba(23, 25, 31, 0.45)`), with zero backdrop blur.

---

## Shapes

Refined, disciplined corner radii keep the enterprise workspace sharp and structured without feeling boxy or overly playful.

- **Buttons & Inputs:** `8px` (`DEFAULT`).
- **Cards, Tables & Panels:** `12px` (`md`).
- **Drawers & Modals:** `16px` (`lg`) on dialog corners.
- **Status Badges & Filter Chips:** `9999px` (`full`) for compact pills, or `6px` (`sm`) for rectangular tags.

```yaml
rounded:
  sm: 6px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  full: 9999px
```

---

## Motion & Micro-interaction

Interactions are crisp, immediate, and functional. Respect `prefers-reduced-motion` and animate only `transform`, `opacity`, and `color`.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 220ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

---

## Voice & Content Strategy

- **Tone:** Professional, direct, natural Egyptian enterprise Arabic. Avoid literal translations of database terms (e.g., use `فرص المبيعات` not `الفرص البيعية البرمجية`, `مصدر الوصول` not `قناة الاستحواذ التقنية`).
- **Action Labels:** Clear verb-noun phrases (`إضافة عميل جديد`, `حفظ العميل`, `تأكيد التعاقد`, `جدولة متابعة`).
- **Currency & Units:** Always format Egyptian Pounds as `ج.م` (e.g. `450,000 ج.م`) and property area as `م²` (e.g. `240 م²`).
- **Form, Table & Chart Patterns:** Group drawers into logical sections (`بيانات العميل`, `مصدر الوصول`, `إدارة العلاقة`) with sticky footers; use sticky table headers, 48px–56px row heights, and clean overflow action menus (`more_vert`); pair every chart with clear Arabic legends, readable axes, and distinct color encodings.
- **Accessibility:** Minimum 4.5:1 text contrast, 40px+ touch/click targets on primary controls, keyboard-focusable rings (`#C8102E`), and paired icon + text indicators on all semantic statuses.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Table** → `@components/table.html` — `table-standard`, `table-interactive`, `table-selectable`
- **Tabs** → `@components/tabs.html` — `tabs-horizontal`, `tabs-with-icon`
