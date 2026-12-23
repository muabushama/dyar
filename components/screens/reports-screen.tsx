'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Download, Printer, Search } from 'lucide-react';
import { dyarRequest } from '@/lib/dyar-api';
import { useDyar } from '@/lib/dyar-context';
import { staffNet } from '@/lib/money';
import { NAV_MODULES } from '@/lib/dyar-data';
import { ModuleId } from '@/lib/dyar-types';
import { later } from './crm/crm-ui';
import { unavailableLabel } from './gated';

interface ReportUser {
  id: string;
  username: string;
  ar_name: string;
  en_name: string;
  email: string | null;
  phone?: string | null;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
  roles: Array<{ id: string; code: string; arName: string; enName: string }>;
}

type ReportTab =
  | 'timeline'
  | 'projects'
  | 'sales'
  | 'tech'
  | 'qc'
  | 'field'
  | 'hr'
  | 'finance'
  | 'tasks'
  | 'accounts';

interface Column {
  key: string;
  ar: string;
  en: string;
}

interface ReportRow {
  id: string;
  values: Record<string, string>;
  sortAt?: string;
}

const TABS: Array<{ id: ReportTab; ar: string; en: string }> = [
  { id: 'timeline', ar: 'سجل الأحداث', en: 'Activity Log' },
  { id: 'projects', ar: 'المشاريع', en: 'Projects' },
  { id: 'sales', ar: 'المبيعات والعملاء', en: 'Sales & Clients' },
  { id: 'tech', ar: 'المكتب الفني', en: 'Technical Office' },
  { id: 'qc', ar: 'مراقبة الجودة', en: 'Quality Control' },
  { id: 'field', ar: 'الموقع والملاحظات', en: 'Site & Snags' },
  { id: 'hr', ar: 'الموارد البشرية', en: 'HR & Attendance' },
  { id: 'finance', ar: 'المالية والاعتمادات', en: 'Finance & Approvals' },
  { id: 'tasks', ar: 'المهام', en: 'Tasks' },
  { id: 'accounts', ar: 'الحسابات', en: 'Accounts' },
];

function dayKey(value?: string): string {
  if (!value) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '';
  const year = parsed.getFullYear();
  const month = String(parsed.getMonth() + 1).padStart(2, '0');
  const day = String(parsed.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function inRange(value: string | undefined, from: string, to: string): boolean {
  if (!from && !to) return true;
  const day = dayKey(value);
  if (!day) return true;
  if (from && day < from) return false;
  if (to && day > to) return false;
  return true;
}

function csvEscape(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

export function ReportsScreen() {
  const {
    lang,
    state,
    hasPermission,
    fmtNum,
    fmtCurrency,
    fmtDate,
    fmtDateTime,
    showToast,
  } = useDyar();

  const [tab, setTab] = useState<ReportTab>('timeline');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [query, setQuery] = useState('');

  const canReadUsers = hasPermission('users.read');
  const [remoteUsers, setRemoteUsers] = useState<ReportUser[]>([]);
  const [usersError, setUsersError] = useState<string | null>(null);

  useEffect(() => {
    if (!canReadUsers) return;
    return later(() => {
      void dyarRequest<ReportUser[]>('/api/admin/users')
        .then((rows) => {
          setRemoteUsers(rows);
          setUsersError(null);
        })
        .catch((error: Error) => {
          setRemoteUsers([]);
          setUsersError(error.message);
        });
    });
  }, [canReadUsers]);

  const reports = useMemo(() => {
    const users = canReadUsers ? remoteUsers : [];
    const t = (ar: string, en: string) => (lang === 'ar' ? ar : en);
    const stamp = (iso?: string) => (iso ? fmtDateTime(iso) : '—');
    const dateOnly = (iso?: string) => (iso ? fmtDate(iso) : '—');
    const moduleName = (id: ModuleId) => {
      const found = NAV_MODULES.find((item) => item.id === id);
      return found ? (lang === 'ar' ? found.ar : found.en) : id;
    };
    const leadStatus = (status: string) =>
      ({
        new: t('عميل جديد', 'New'),
        visit: t('معاينة مجدولة', 'Visit'),
        drawings: t('تجهيز الرسومات', 'Drawings'),
        negotiation: t('تفاوض', 'Negotiation'),
        contracted: t('تم التعاقد', 'Contracted'),
      }[status] || status);
    const irStatus = (status: string) =>
      ({
        pending: t('قيد الانتظار', 'Pending'),
        approved: t('معتمد', 'Approved'),
        comments: t('معتمد بملاحظات', 'With comments'),
        rejected: t('مرفوض', 'Rejected'),
      }[status] || status);
    const projectStatus = (status: string) =>
      ({
        onTrack: t('ضمن الجدول', 'On track'),
        delayed: t('متأخر', 'Delayed'),
        atRisk: t('معرّض للخطر', 'At risk'),
      }[status] || status);
    const match = (text: string) => {
      const q = query.trim().toLowerCase();
      return !q || text.toLowerCase().includes(q);
    };

    const timelineCols: Column[] = [
      { key: 'when', ar: 'التاريخ والساعة', en: 'Date & Time' },
      { key: 'module', ar: 'القسم', en: 'Module' },
      { key: 'kind', ar: 'النوع', en: 'Type' },
      { key: 'code', ar: 'الرقم', en: 'Code' },
      { key: 'title', ar: 'البيان', en: 'Description' },
      { key: 'detail', ar: 'التفاصيل', en: 'Details' },
    ];

    const timelineRows: ReportRow[] = [];
    const pushEvent = (
      id: string,
      at: string | undefined,
      module: string,
      kind: string,
      code: string,
      title: string,
      detail: string
    ) => {
      if (!inRange(at, fromDate, toDate)) return;
      const when = stamp(at);
      if (!match(`${code} ${title} ${detail} ${kind} ${module}`)) return;
      timelineRows.push({
        id,
        sortAt: at || '',
        values: { when, module, kind, code, title, detail },
      });
    };

    state.projects.forEach((item) => {
      pushEvent(
        `p-${item.id}`,
        item.createdAt || item.deadline,
        t('المشاريع', 'Projects'),
        t('مشروع', 'Project'),
        item.id,
        lang === 'ar' ? item.arName : item.enName,
        `${lang === 'ar' ? item.arClient : item.enClient} · ${t('تسليم', 'Deadline')} ${dateOnly(item.deadline)} · ${fmtCurrency(item.contract)}`
      );
    });
    state.leads.forEach((item) => {
      pushEvent(
        `l-${item.id}`,
        item.createdAt || item.followUp,
        t('المبيعات', 'Sales'),
        t('عميل محتمل', 'Lead'),
        item.id,
        lang === 'ar' ? item.arName : item.enName,
        `${leadStatus(item.status)} · ${t('متابعة', 'Follow-up')} ${dateOnly(item.followUp)}`
      );
      (item.followUps || []).forEach((follow) => {
        pushEvent(
          `fu-${follow.id}`,
          follow.createdAt || follow.date,
          t('المبيعات', 'Sales'),
          t('متابعة عميل', 'Lead follow-up'),
          follow.id,
          lang === 'ar' ? follow.arNote : follow.enNote,
          `${lang === 'ar' ? item.arName : item.enName} · ${lang === 'ar' ? follow.byAr : follow.byEn}`
        );
      });
    });
    state.drawingRequests.forEach((item) => {
      pushEvent(
        `dr-${item.id}`,
        item.createdAt || item.requestedAt,
        t('المكتب الفني', 'Technical Office'),
        t('طلب رسومات', 'Drawing request'),
        item.id,
        lang === 'ar' ? item.arClient : item.enClient,
        `${item.types.join(' · ')} · ${dateOnly(item.requestedAt)}`
      );
    });
    state.approvals.forEach((item) => {
      pushEvent(
        `ap-${item.id}`,
        item.createdAt,
        t('المالية', 'Finance'),
        t('اعتماد', 'Approval'),
        item.id,
        lang === 'ar' ? item.arTitle : item.enTitle,
        `${lang === 'ar' ? item.arDesc : item.enDesc} · ${fmtCurrency(item.amount)}`
      );
    });
    state.irs.forEach((item) => {
      pushEvent(
        `ir-${item.id}`,
        item.createdAt || item.updatedAt,
        t('مراقبة الجودة', 'Quality Control'),
        t('طلب استلام', 'Inspection request'),
        item.id,
        lang === 'ar' ? item.arItem : item.enItem,
        `${lang === 'ar' ? item.arProj : item.enProj} · ${irStatus(item.status)}`
      );
    });
    state.snags.forEach((item) => {
      pushEvent(
        `sg-${item.id}`,
        item.createdAt || item.date,
        t('الموقع', 'Field'),
        t('ملاحظة ميدانية', 'Snag'),
        item.id,
        lang === 'ar' ? item.arTitle : item.enTitle,
        `${lang === 'ar' ? item.arProj : item.enProj} · ${item.status === 'open' ? t('مفتوحة', 'Open') : t('مغلقة', 'Resolved')}`
      );
    });
    state.dailyReports.forEach((item) => {
      pushEvent(
        `dsr-${item.id}`,
        item.createdAt || item.date,
        t('الموقع', 'Field'),
        t('تقرير يومي', 'Daily report'),
        item.id,
        lang === 'ar' ? item.arProj : item.enProj,
        `${fmtNum(item.workers)} ${t('عامل', 'workers')} · ${item.weather}`
      );
    });
    state.materialRequests.forEach((item) => {
      pushEvent(
        `mr-${item.id}`,
        item.createdAt || item.date,
        t('المشتريات', 'Procurement'),
        t('طلب خامات', 'Material request'),
        item.id,
        item.material,
        `${fmtNum(item.qty)} · ${lang === 'ar' ? item.arProj : item.enProj}`
      );
    });
    state.tasks.forEach((item) => {
      pushEvent(
        `tk-${item.id}`,
        item.createdAt || item.deadline,
        t('المهام', 'Tasks'),
        t('مهمة', 'Task'),
        item.id,
        lang === 'ar' ? item.arTitle : item.enTitle,
        `${t('تسليم', 'Deadline')} ${dateOnly(item.deadline)} · ${item.status === 'done' ? t('مكتمل', 'Done') : t('قيد التنفيذ', 'In progress')}`
      );
    });
    state.staff.forEach((item) => {
      pushEvent(
        `st-${item.id}`,
        item.updatedAt || item.createdAt,
        t('الموارد البشرية', 'HR'),
        t('حضور وانصراف', 'Attendance'),
        item.id,
        lang === 'ar' ? item.arName : item.enName,
        `${t('دخول', 'In')} ${item.checkIn || '—'} · ${t('خروج', 'Out')} ${item.checkOut || '—'} · ${fmtNum(item.hours)} ${t('ساعة', 'hrs')}`
      );
    });
    state.notifications.forEach((item) => {
      pushEvent(
        `n-${item.id}`,
        item.createdAt,
        moduleName(item.module),
        t('إشعار', 'Notification'),
        item.id,
        lang === 'ar' ? item.arText : item.enText,
        lang === 'ar' ? item.timeAr : item.timeEn
      );
    });
    (users || []).forEach((item) => {
      pushEvent(
        `acc-${item.id}`,
        item.created_at,
        t('الحسابات', 'Accounts'),
        t('حساب مستخدم', 'User account'),
        item.id,
        lang === 'ar' ? item.ar_name : item.en_name,
        `${item.username} · ${(item.roles || []).map((role) => (lang === 'ar' ? role.arName : role.enName)).join(' · ')}`
      );
    });
    timelineRows.sort((a, b) => (b.sortAt || '').localeCompare(a.sortAt || ''));

    const projectCols: Column[] = [
      { key: 'code', ar: 'الرقم', en: 'Code' },
      { key: 'created', ar: 'تاريخ ووقت الإنشاء', en: 'Created at' },
      { key: 'updated', ar: 'آخر تحديث', en: 'Updated at' },
      { key: 'deadline', ar: 'تاريخ التسليم', en: 'Deadline' },
      { key: 'name', ar: 'المشروع', en: 'Project' },
      { key: 'client', ar: 'العميل', en: 'Client' },
      { key: 'pm', ar: 'مدير المشروع', en: 'PM' },
      { key: 'contract', ar: 'قيمة التعاقد', en: 'Contract' },
      { key: 'cost', ar: 'التكلفة', en: 'Cost' },
      { key: 'profit', ar: 'الربح', en: 'Profit' },
      { key: 'completion', ar: 'نسبة الإنجاز', en: 'Completion' },
      { key: 'status', ar: 'الحالة', en: 'Status' },
    ];
    const projectRows: ReportRow[] = state.projects
      .filter((item) => inRange(item.createdAt || item.deadline, fromDate, toDate))
      .filter((item) => match(`${item.id} ${item.arName} ${item.enName} ${item.arClient} ${item.enClient}`))
      .map((item) => ({
        id: item.id,
        values: {
          code: item.id,
          name: lang === 'ar' ? item.arName : item.enName,
          client: lang === 'ar' ? item.arClient : item.enClient,
          pm: lang === 'ar' ? item.arPm : item.enPm,
          contract: fmtCurrency(item.contract),
          cost: fmtCurrency(item.cost),
          profit: fmtCurrency(item.profit),
          completion: `${fmtNum(item.completion)}%`,
          status: projectStatus(item.status),
          deadline: dateOnly(item.deadline),
          created: stamp(item.createdAt),
          updated: stamp(item.updatedAt),
        },
      }));

    const salesCols: Column[] = [
      { key: 'code', ar: 'الرقم', en: 'Code' },
      { key: 'created', ar: 'تاريخ ووقت الإنشاء', en: 'Created at' },
      { key: 'follow', ar: 'تاريخ المتابعة', en: 'Follow-up date' },
      { key: 'name', ar: 'العميل', en: 'Client' },
      { key: 'phone', ar: 'الهاتف', en: 'Phone' },
      { key: 'loc', ar: 'الموقع', en: 'Location' },
      { key: 'area', ar: 'المساحة', en: 'Area' },
      { key: 'finish', ar: 'التشطيب', en: 'Finish' },
      { key: 'emp', ar: 'المسؤول', en: 'Owner' },
      { key: 'status', ar: 'المرحلة', en: 'Stage' },
      { key: 'notes', ar: 'المتابعات', en: 'Follow-ups' },
    ];
    const salesRows: ReportRow[] = state.leads
      .filter((item) => inRange(item.createdAt || item.followUp, fromDate, toDate))
      .filter((item) => match(`${item.id} ${item.arName} ${item.enName} ${item.phone}`))
      .map((item) => ({
        id: item.id,
        values: {
          code: item.id,
          name: lang === 'ar' ? item.arName : item.enName,
          phone: item.phone,
          loc: lang === 'ar' ? item.arLoc : item.enLoc,
          area: `${fmtNum(item.area)} ${t('م²', 'm²')}`,
          finish: lang === 'ar' ? item.arFinish : item.enFinish,
          emp: lang === 'ar' ? item.arEmp : item.enEmp,
          status: leadStatus(item.status),
          follow: dateOnly(item.followUp),
          notes: String(item.followUps?.length || 0),
          created: stamp(item.createdAt),
        },
      }));

    const techCols: Column[] = [
      { key: 'code', ar: 'الرقم', en: 'Code' },
      { key: 'created', ar: 'تاريخ ووقت الإنشاء', en: 'Created at' },
      { key: 'updated', ar: 'آخر تحديث', en: 'Updated at' },
      { key: 'requested', ar: 'تاريخ الطلب', en: 'Requested' },
      { key: 'client', ar: 'العميل', en: 'Client' },
      { key: 'loc', ar: 'الموقع', en: 'Location' },
      { key: 'types', ar: 'أنواع الرسومات', en: 'Drawing types' },
      { key: 'status', ar: 'الحالة', en: 'Status' },
    ];
    const drawingStatus = (status: string) =>
      ({ pending: t('قيد الانتظار', 'Pending'), in_review: t('قيد المراجعة', 'In review'), issued: t('صادر', 'Issued') }[status] || status);
    const techRows: ReportRow[] = state.drawingRequests
      .filter((item) => inRange(item.createdAt || item.requestedAt, fromDate, toDate))
      .filter((item) => match(`${item.id} ${item.arClient} ${item.enClient}`))
      .map((item) => ({
        id: item.id,
        values: {
          code: item.id,
          client: lang === 'ar' ? item.arClient : item.enClient,
          loc: lang === 'ar' ? item.arLoc : item.enLoc,
          types: item.types.join(' · '),
          requested: dateOnly(item.requestedAt),
          status: drawingStatus(item.status),
          created: stamp(item.createdAt),
          updated: stamp(item.updatedAt),
        },
      }));

    const qcCols: Column[] = [
      { key: 'code', ar: 'رقم الطلب', en: 'IR No.' },
      { key: 'created', ar: 'تاريخ ووقت الإنشاء', en: 'Created at' },
      { key: 'updated', ar: 'آخر تحديث', en: 'Updated at' },
      { key: 'reinspect', ar: 'تاريخ إعادة الاستلام', en: 'Re-inspection date' },
      { key: 'project', ar: 'المشروع', en: 'Project' },
      { key: 'item', ar: 'البند', en: 'Work item' },
      { key: 'eng', ar: 'المهندس', en: 'Engineer' },
      { key: 'status', ar: 'الحالة', en: 'Status' },
      { key: 'scan', ar: 'المسح الموقع', en: 'Signed scan' },
      { key: 'drawing', ar: 'اللوحة المرجعية', en: 'Drawing' },
      { key: 'reason', ar: 'سبب الرفض / الملاحظات', en: 'Reason / comments' },
    ];
    const qcRows: ReportRow[] = state.irs
      .filter((item) => inRange(item.createdAt || item.reinspectionDate, fromDate, toDate))
      .filter((item) => match(`${item.id} ${item.arItem} ${item.enItem} ${item.arProj}`))
      .map((item) => ({
        id: item.id,
        values: {
          code: item.id,
          project: lang === 'ar' ? item.arProj : item.enProj,
          item: lang === 'ar' ? item.arItem : item.enItem,
          eng: lang === 'ar' ? item.arEng : item.enEng,
          status: irStatus(item.status),
          scan: item.signedScan ? t('مرفق', 'Attached') : t('غير مرفق', 'Missing'),
          drawing: item.drawingRef || '—',
          reinspect: dateOnly(item.reinspectionDate),
          reason: item.snagReason || '—',
          created: stamp(item.createdAt),
          updated: stamp(item.updatedAt),
        },
      }));

    const fieldCols: Column[] = [
      { key: 'code', ar: 'الرقم', en: 'Code' },
      { key: 'created', ar: 'تاريخ ووقت التسجيل', en: 'Recorded at' },
      { key: 'opDate', ar: 'التاريخ التشغيلي', en: 'Operational date' },
      { key: 'kind', ar: 'النوع', en: 'Type' },
      { key: 'project', ar: 'المشروع', en: 'Project' },
      { key: 'title', ar: 'البيان', en: 'Description' },
      { key: 'status', ar: 'الحالة', en: 'Status' },
    ];
    const fieldRows: ReportRow[] = [
      ...state.snags
        .filter((item) => inRange(item.createdAt || item.date, fromDate, toDate))
        .map((item) => ({
          id: item.id,
          values: {
            kind: t('ملاحظة ميدانية', 'Snag'),
            code: item.id,
            project: lang === 'ar' ? item.arProj : item.enProj,
            title: lang === 'ar' ? item.arTitle : item.enTitle,
            status: item.status === 'open' ? t('مفتوحة', 'Open') : t('مغلقة', 'Resolved'),
            opDate: dateOnly(item.date),
            created: stamp(item.createdAt),
          },
        })),
      ...state.dailyReports
        .filter((item) => inRange(item.createdAt || item.date, fromDate, toDate))
        .map((item) => ({
          id: item.id,
          values: {
            kind: t('تقرير يومي', 'Daily report'),
            code: item.id,
            project: lang === 'ar' ? item.arProj : item.enProj,
            title: `${fmtNum(item.workers)} ${t('عامل', 'workers')} · ${item.weather} · ${item.activities}`,
            status: t('مُرسل', 'Submitted'),
            opDate: dateOnly(item.date),
            created: stamp(item.createdAt),
          },
        })),
      ...state.materialRequests
        .filter((item) => inRange(item.createdAt || item.date, fromDate, toDate))
        .map((item) => ({
          id: item.id,
          values: {
            kind: t('طلب خامات', 'Material request'),
            code: item.id,
            project: lang === 'ar' ? item.arProj : item.enProj,
            title: `${item.material} · ${fmtNum(item.qty)}`,
            status: item.status === 'approved' ? t('معتمد', 'Approved') : t('قيد الانتظار', 'Pending'),
            opDate: dateOnly(item.date),
            created: stamp(item.createdAt),
          },
        })),
    ].filter((row) => match(Object.values(row.values).join(' ')));

    const hrCols: Column[] = [
      { key: 'code', ar: 'الرقم', en: 'Code' },
      { key: 'in', ar: 'ساعة الدخول', en: 'Check-in' },
      { key: 'out', ar: 'ساعة الخروج', en: 'Check-out' },
      { key: 'hours', ar: 'عدد الساعات', en: 'Hours' },
      { key: 'created', ar: 'تاريخ ووقت الإنشاء', en: 'Created at' },
      { key: 'updated', ar: 'آخر تحديث', en: 'Updated at' },
      { key: 'name', ar: 'الموظف', en: 'Employee' },
      { key: 'title', ar: 'المسمى', en: 'Title' },
      { key: 'dept', ar: 'القسم', en: 'Dept' },
      { key: 'project', ar: 'المشروع', en: 'Project' },
      { key: 'att', ar: 'الحضور', en: 'Attendance' },
      { key: 'net', ar: 'صافي الراتب', en: 'Net pay' },
      { key: 'pay', ar: 'حالة الصرف', en: 'Payroll' },
    ];
    const deptName = (dept: string) =>
      ({ site: t('المواقع', 'Site'), tech: t('المكتب الفني', 'Technical'), qc: t('الجودة', 'QC'), sales: t('المبيعات', 'Sales') }[dept] || dept);
    const hrRows: ReportRow[] = state.staff
      .filter((item) => inRange(item.updatedAt || item.createdAt, fromDate, toDate))
      .filter((item) => match(`${item.id} ${item.arName} ${item.enName}`))
      .map((item) => ({
        id: item.id,
        values: {
          code: item.id,
          name: lang === 'ar' ? item.arName : item.enName,
          title: lang === 'ar' ? item.arTitle : item.enTitle,
          dept: deptName(item.dept),
          project: lang === 'ar' ? item.arProj : item.enProj,
          in: item.checkIn || '—',
          out: item.checkOut || '—',
          hours: fmtNum(item.hours),
          att: item.attStatus === 'late' ? t('تأخير', 'Late') : t('حاضر', 'Present'),
          net: fmtCurrency(staffNet(item)),
          pay: item.payStatus === 'paid' ? t('مصروف', 'Paid') : t('معلق', 'Pending'),
          created: stamp(item.createdAt),
          updated: stamp(item.updatedAt),
        },
      }));

    const financeCols: Column[] = [
      { key: 'code', ar: 'الرقم', en: 'Code' },
      { key: 'created', ar: 'تاريخ ووقت التسجيل', en: 'Recorded at' },
      { key: 'kind', ar: 'النوع', en: 'Type' },
      { key: 'title', ar: 'البيان', en: 'Description' },
      { key: 'amount', ar: 'المبلغ', en: 'Amount' },
      { key: 'status', ar: 'الحالة', en: 'Status' },
    ];
    const financeRows: ReportRow[] = [
      ...state.approvals
        .filter((item) => inRange(item.createdAt, fromDate, toDate))
        .map((item) => ({
          id: item.id,
          values: {
            kind: t('اعتماد مالي', 'Approval'),
            code: item.id,
            title: lang === 'ar' ? `${item.arTitle} — ${item.arDesc}` : `${item.enTitle} — ${item.enDesc}`,
            amount: fmtCurrency(item.amount),
            status: t('بانتظار الاعتماد', 'Pending approval'),
            created: stamp(item.createdAt),
          },
        })),
      ...state.projects
        .filter((item) => inRange(item.createdAt || item.deadline, fromDate, toDate))
        .map((item) => ({
          id: `fin-${item.id}`,
          values: {
            kind: t('عقد مشروع', 'Project contract'),
            code: item.id,
            title: lang === 'ar' ? item.arName : item.enName,
            amount: fmtCurrency(item.contract),
            status: projectStatus(item.status),
            created: stamp(item.createdAt),
          },
        })),
      ...state.staff
        .filter((item) => inRange(item.updatedAt || item.createdAt, fromDate, toDate))
        .map((item) => ({
          id: `pay-${item.id}`,
          values: {
            kind: t('مسير راتب', 'Payroll'),
            code: item.id,
            title: lang === 'ar' ? item.arName : item.enName,
            amount: fmtCurrency(staffNet(item)),
            status: item.payStatus === 'paid' ? t('مصروف', 'Paid') : t('معلق', 'Pending'),
            created: stamp(item.updatedAt || item.createdAt),
          },
        })),
    ].filter((row) => match(Object.values(row.values).join(' ')));

    const taskCols: Column[] = [
      { key: 'code', ar: 'الرقم', en: 'Code' },
      { key: 'created', ar: 'تاريخ ووقت الإنشاء', en: 'Created at' },
      { key: 'updated', ar: 'آخر تحديث', en: 'Updated at' },
      { key: 'deadline', ar: 'تاريخ التسليم', en: 'Deadline' },
      { key: 'title', ar: 'المهمة', en: 'Task' },
      { key: 'emp', ar: 'المكلف', en: 'Assignee' },
      { key: 'project', ar: 'المشروع', en: 'Project' },
      { key: 'status', ar: 'الحالة', en: 'Status' },
    ];
    const taskRows: ReportRow[] = state.tasks
      .filter((item) => inRange(item.createdAt || item.deadline, fromDate, toDate))
      .filter((item) => match(`${item.id} ${item.arTitle} ${item.enTitle}`))
      .map((item) => {
        const emp = state.staff.find((staff) => staff.id === item.empId);
        return {
          id: item.id,
          values: {
            code: item.id,
            title: lang === 'ar' ? item.arTitle : item.enTitle,
            emp: emp ? (lang === 'ar' ? emp.arName : emp.enName) : item.empId,
            project: lang === 'ar' ? item.arProj : item.enProj,
            deadline: dateOnly(item.deadline),
            status: item.status === 'done' ? t('مكتمل', 'Completed') : t('قيد التنفيذ', 'In progress'),
            created: stamp(item.createdAt),
            updated: stamp(item.updatedAt),
          },
        };
      });

    const accountCols: Column[] = [
      { key: 'code', ar: 'الرقم', en: 'Code' },
      { key: 'created', ar: 'تاريخ ووقت الإنشاء', en: 'Created at' },
      { key: 'updated', ar: 'آخر تحديث', en: 'Updated at' },
      { key: 'user', ar: 'اسم المستخدم', en: 'Username' },
      { key: 'name', ar: 'الاسم', en: 'Name' },
      { key: 'role', ar: 'الدور', en: 'Role' },
      { key: 'email', ar: 'البريد', en: 'Email' },
      { key: 'phone', ar: 'الهاتف', en: 'Phone' },
      { key: 'modules', ar: 'عدد الأدوار', en: 'Roles' },
      { key: 'status', ar: 'الحالة', en: 'Status' },
    ];
    const accountRows: ReportRow[] = (users || [])
      .filter((item) => inRange(item.created_at, fromDate, toDate))
      .filter((item) => match(`${item.id} ${item.username} ${item.ar_name} ${item.en_name}`))
      .map((item) => ({
        id: item.id,
        values: {
          code: item.id,
          user: item.username,
          name: lang === 'ar' ? item.ar_name : item.en_name,
          role: (item.roles || []).map((role) => (lang === 'ar' ? role.arName : role.enName)).join(' · ') || '—',
          email: item.email || '—',
          phone: item.phone || '—',
          modules: fmtNum((item.roles || []).length),
          status: item.is_active ? t('نشط', 'Active') : t('موقوف', 'Inactive'),
          created: stamp(item.created_at),
          updated: stamp(item.updated_at),
        },
      }));

    return {
      timeline: { cols: timelineCols, rows: timelineRows },
      projects: { cols: projectCols, rows: projectRows },
      sales: { cols: salesCols, rows: salesRows },
      tech: { cols: techCols, rows: techRows },
      qc: { cols: qcCols, rows: qcRows },
      field: { cols: fieldCols, rows: fieldRows },
      hr: { cols: hrCols, rows: hrRows },
      finance: { cols: financeCols, rows: financeRows },
      tasks: { cols: taskCols, rows: taskRows },
      accounts: { cols: accountCols, rows: accountRows },
    };
  }, [canReadUsers, fmtCurrency, fmtDate, fmtDateTime, fmtNum, fromDate, lang, query, remoteUsers, state, toDate]);

  const t = (ar: string, en: string) => (lang === 'ar' ? ar : en);

  const active = reports[tab];
  const totals = {
    projects: state.projects.length,
    leads: state.leads.length,
    irs: state.irs.length,
    tasks: state.tasks.length,
    staff: state.staff.length,
    events: reports.timeline.rows.length,
  };

  const exportCsv = () => {
    const header = active.cols.map((col) => (lang === 'ar' ? col.ar : col.en));
    const lines = [
      header.map(csvEscape).join(','),
      ...active.rows.map((row) => active.cols.map((col) => csvEscape(row.values[col.key] || '')).join(',')),
    ];
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const tabLabel = TABS.find((item) => item.id === tab);
    link.href = url;
    link.download = `dyar-report-${tab}-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    showToast(
      lang === 'ar'
        ? `تم تنزيل تقرير ${tabLabel?.ar || ''}`
        : `Downloaded ${tabLabel?.en || ''} report`
    );
  };

  const printReport = () => {
    window.print();
  };

  return (
    <div className="flex flex-col gap-6" id="dyar-report-print">
      <style>{`
        @media print {
          aside, header, .dyar-no-print { display: none !important; }
          footer { display: flex !important; }
          main { padding: 0 !important; }
          #dyar-report-print { color: #000; }
          table { font-size: 11px; }
        }
      `}</style>

      <section className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-headline text-headline-lg text-primary">
            {t('تقارير النظام الشاملة', 'Complete System Reports')}
          </h1>
          <p className="font-body text-body-md text-on-surface-variant">
            {t(
              'كل بيانات ديار مع تاريخ ووقت الإنشاء والتحديث، والحضور بالساعة، والمواعيد التشغيلية',
              'Every DYAR record with created/updated date and time, attendance hours, and operational dates'
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 dyar-no-print">
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-outline-variant bg-surface hover:bg-surface-container font-label text-label-md text-primary"
          >
            <Download className="w-4 h-4 text-accent" />
            {t('تصدير CSV', 'Export CSV')}
          </button>
          <button
            type="button"
            onClick={printReport}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-primary text-on-primary font-label text-label-md"
          >
            <Printer className="w-4 h-4" />
            {t('طباعة التقرير', 'Print report')}
          </button>
        </div>
      </section>

      <section className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        {[
          { ar: 'المشاريع', en: 'Projects', val: totals.projects },
          { ar: 'العملاء', en: 'Leads', val: totals.leads },
          { ar: 'طلبات الاستلام', en: 'IRs', val: totals.irs },
          { ar: 'المهام', en: 'Tasks', val: totals.tasks },
          { ar: 'الموظفون', en: 'Staff', val: totals.staff },
          { ar: 'الأحداث الظاهرة', en: 'Visible events', val: totals.events },
        ].map((card) => (
          <article key={card.en} className="bg-surface border border-outline-variant rounded-md p-3.5">
            <p className="font-label text-label-sm text-on-surface-variant">{t(card.ar, card.en)}</p>
            <p className="font-headline text-title-lg text-primary tabular-nums">{fmtNum(card.val)}</p>
          </article>
        ))}
      </section>

      <section className="bg-surface border border-outline-variant rounded-md p-4 flex flex-col gap-3 dyar-no-print">
        <div className="flex flex-wrap gap-2">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3 py-1.5 rounded font-label text-label-sm ${
                tab === item.id
                  ? 'bg-primary text-on-primary'
                  : 'border border-outline-variant text-on-surface hover:bg-surface-container'
              }`}
            >
              {t(item.ar, item.en)}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">{t('من تاريخ', 'From date')}</span>
            <input
              type="date"
              value={fromDate}
              onChange={(event) => setFromDate(event.target.value)}
              className="rounded border border-outline-variant bg-surface-subtle px-3 py-2 text-body-sm"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">{t('إلى تاريخ', 'To date')}</span>
            <input
              type="date"
              value={toDate}
              onChange={(event) => setToDate(event.target.value)}
              className="rounded border border-outline-variant bg-surface-subtle px-3 py-2 text-body-sm"
            />
          </label>
          <label className="md:col-span-2 flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">{t('بحث', 'Search')}</span>
            <div className="relative">
              <Search className="w-4 h-4 text-outline absolute start-3 top-1/2 -translate-y-1/2" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t('ابحث بالاسم أو الرقم أو الحالة...', 'Search by name, code, or status...')}
                className="w-full rounded border border-outline-variant bg-surface-subtle ps-9 pe-3 py-2 text-body-sm"
              />
            </div>
          </label>
        </div>
      </section>

      <section className="bg-surface border border-outline-variant rounded-md overflow-hidden">
        <header className="px-4 py-3 border-b border-outline-variant flex items-center justify-between gap-3">
          <h2 className="font-headline text-title-lg text-primary">
            {t(TABS.find((item) => item.id === tab)?.ar || '', TABS.find((item) => item.id === tab)?.en || '')}
          </h2>
          <span className="px-2.5 py-0.5 rounded-full bg-info-container text-on-info-container font-label text-label-sm tabular-nums">
            {fmtNum(active.rows.length)}
          </span>
        </header>
        <div className="overflow-x-auto">
          <table className="w-full text-start border-collapse min-w-[720px]">
            <thead className="bg-surface-container-low border-b border-outline-variant">
              <tr>
                {active.cols.map((col) => (
                  <th
                    key={col.key}
                    className="px-3 py-2.5 text-start font-label text-label-sm text-on-surface-variant whitespace-nowrap"
                  >
                    {t(col.ar, col.en)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {active.rows.length === 0 ? (
                <tr>
                  <td colSpan={active.cols.length} className="px-3 py-8 text-center text-body-sm text-on-surface-variant">
                    {tab === 'accounts' && !canReadUsers
                      ? unavailableLabel(lang)
                      : tab === 'accounts' && usersError
                        ? usersError
                        : t('لا توجد سجلات في هذا النطاق', 'No records in this range')}
                  </td>
                </tr>
              ) : (
                active.rows.map((row) => (
                  <tr key={row.id} className="align-top hover:bg-surface-container-low/60">
                    {active.cols.map((col) => (
                      <td key={col.key} className="px-3 py-2.5 font-body text-body-sm text-on-surface whitespace-nowrap">
                        {row.values[col.key] || '—'}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
