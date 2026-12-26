'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { z } from 'zod';
import {
  Button,
  Cluster,
  ComboboxField,
  DatePickerField,
  Drawer,
  FieldErrorsProvider,
  NumberField,
  PhoneField,
  TextAreaField,
  TextField,
  TimePickerField,
  validateForm,
} from '@/components/ui';
import {
  createCustomer,
  createLead,
  createUnit,
  listCampaigns,
  listCustomers,
  listLeads,
  listUnits,
  scheduleLeadFollowUp,
  type CrmAssignee,
  type CrmCampaign,
  type CrmCustomer,
  type CrmLead,
  type CrmLookup,
  type CrmUnit,
} from '@/lib/crm-api';
import {
  followUpComplete,
  followUpStarted,
  identifyUncertainMutation,
  intakeFinishSummary,
  MutationReconcileError,
  opportunityMutationFingerprint,
  saveDraftsSequentially,
  unitMutationFingerprint,
} from '@/lib/crm-intake-save';
import { DyarApiError } from '@/lib/dyar-api';
import { optionalText, optionalUuid, requiredText } from '@/lib/form-schema';
import type { Lang } from '@/lib/dyar-types';
import {
  AssigneeField,
  FormSection,
  later,
  lookupCombobox,
  lookupLabel,
  channelOptions,
  formatArea,
  tFor,
  type Translate,
} from './crm-ui';

type Step = 1 | 2 | 3 | 4;

type UnitDraft = {
  key: string;
  id?: string;
  saved: boolean;
  retryBlocked?: boolean;
  reconcileCandidates?: Array<{ id: string; label: string }>;
  unitType: string;
  address: string;
  areaName: string;
  areaM2: string;
  finishingStatus: string;
  notes: string;
};

type OpportunityDraft = {
  key: string;
  id?: string;
  saved: boolean;
  retryBlocked?: boolean;
  reconcileCandidates?: Array<{ id: string; label: string }>;
  unitKey: string;
  location: string;
  area: string;
  finishing: string;
  source: string;
  campaignId: string;
  assignedUserId: string;
  notes: string;
};

type FollowDraft = {
  date: string;
  time: string;
  channel: string;
  assignedUserId: string;
  notes: string;
  saved: boolean;
  id?: string;
};

const emptyCustomer = {
  fullName: '',
  phone: '',
  extraPhone: '',
  source: '',
  campaignId: '',
  email: '',
  customerType: '',
  notes: '',
  assignedUserId: '',
};

function customerSchema(t: Translate) {
  return z.object({
    fullName: requiredText(t('الاسم مطلوب', 'Name is required')),
    phone: requiredText(t('الهاتف مطلوب', 'Phone is required')),
    extraPhone: optionalText,
    source: optionalText,
    campaignId: optionalUuid,
    email: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().email(t('بريد غير صالح', 'Invalid email')).optional()
    ),
    customerType: optionalText,
    notes: optionalText,
    assignedUserId: optionalUuid,
  });
}

function emptyUnit(): UnitDraft {
  return {
    key: `u-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    saved: false,
    unitType: '',
    address: '',
    areaName: '',
    areaM2: '',
    finishingStatus: '',
    notes: '',
  };
}

function emptyOpportunity(unitKey = ''): OpportunityDraft {
  return {
    key: `o-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    saved: false,
    unitKey,
    location: '',
    area: '',
    finishing: '',
    source: '',
    campaignId: '',
    assignedUserId: '',
    notes: '',
  };
}

function candidateList(err: DyarApiError): Array<{ id: string; code: string; fullName: string; phone: string }> {
  const raw = err.details.candidates;
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is { id: string; code: string; fullName: string; phone: string } => {
    return Boolean(item && typeof item === 'object' && 'id' in item);
  });
}

export function CustomerIntakeDrawer({
  open,
  lang,
  can,
  lookups,
  assignees,
  assigneesLoading,
  assigneesError,
  onClose,
  onToast,
  onComplete,
}: {
  open: boolean;
  lang: Lang;
  can: (code: string) => boolean;
  lookups: CrmLookup[];
  assignees: CrmAssignee[];
  assigneesLoading?: boolean;
  assigneesError?: string | null;
  onClose: () => void;
  onToast: (msg: string) => void;
  onComplete: (customerId: string) => void;
}) {
  const t = tFor(lang);
  const optional = t('اختياري', 'Optional');
  const [step, setStep] = useState<Step>(1);
  const [form, setForm] = useState(emptyCustomer);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [customer, setCustomer] = useState<CrmCustomer | null>(null);
  const [reused, setReused] = useState(false);
  const [candidates, setCandidates] = useState<Array<{ id: string; code: string; fullName: string; phone: string }>>([]);
  const [units, setUnits] = useState<UnitDraft[]>([]);
  const [existingUnits, setExistingUnits] = useState<CrmUnit[]>([]);
  const [opportunities, setOpportunities] = useState<OpportunityDraft[]>([emptyOpportunity()]);
  const [follow, setFollow] = useState<FollowDraft>({
    date: '',
    time: '',
    channel: 'call',
    assignedUserId: '',
    notes: '',
    saved: false,
  });
  const [followLeadKey, setFollowLeadKey] = useState('');
  const [campaigns, setCampaigns] = useState<CrmCampaign[]>([]);
  const [createdLeads, setCreatedLeads] = useState<CrmLead[]>([]);
  const [outcome, setOutcome] = useState<string | null>(null);

  const sources = lookupCombobox(lookups, 'acquisition_source', lang);
  const types = lookupCombobox(lookups, 'customer_classification', lang);
  // #region agent log
  if (typeof window !== 'undefined') {
    fetch('http://127.0.0.1:7650/ingest/4bc0c5b5-5232-48c5-98ce-575ac6ab2212',{method:'POST',headers:{'Content-Type':'application/json','X-Debug-Session-Id':'22622b'},body:JSON.stringify({sessionId:'22622b',hypothesisId:'A',location:'components/screens/crm/customer-intake.tsx:lookups',message:'intake combobox options',data:{lookupCount:lookups.length,typeCount:types.length,sourceCount:sources.length,typeSample:types.slice(0,5)},timestamp:Date.now(),runId:'e2e'})}).catch(()=>{});
  }
  // #endregion
  const unitTypes = lookupCombobox(lookups, 'unit_type', lang);
  const finishing = lookupCombobox(lookups, 'finishing_condition', lang);

  const searchCampaigns = useCallback(
    (query: string) => {
      if (!can('advertising.read')) return;
      void listCampaigns({ q: query, limit: 25 })
        .then((page) => setCampaigns(page.items))
        .catch(() => setCampaigns([]));
    },
    [can]
  );

  useEffect(() => {
    if (!open) return;
    return later(() => searchCampaigns(''));
  }, [open, searchCampaigns]);

  useEffect(() => {
    if (!open || form.phone.replace(/\D/g, '').length < 8) return;
    const handle = window.setTimeout(() => {
      void listCustomers({ q: form.phone, limit: 8 })
        .then((page) => {
          if (!customer) setCandidates(page.items.map((item) => ({ id: item.id, code: item.code, fullName: item.fullName, phone: item.phone })));
        })
        .catch(() => undefined);
    }, 280);
    return () => window.clearTimeout(handle);
  }, [form.phone, open, customer]);

  const reset = () => {
    setStep(1);
    setForm(emptyCustomer);
    setErrors({});
    setBusy(false);
    setSubmitting(false);
    setCustomer(null);
    setReused(false);
    setCandidates([]);
    setUnits([]);
    setExistingUnits([]);
    setOpportunities([emptyOpportunity()]);
    setFollow({ date: '', time: '', channel: 'call', assignedUserId: '', notes: '', saved: false });
    setFollowLeadKey('');
    setCreatedLeads([]);
    setOutcome(null);
  };

  const close = () => {
    reset();
    onClose();
  };

  const adoptCustomer = async (item: CrmCustomer | { id: string; code: string; fullName: string; phone: string }) => {
    setBusy(true);
    try {
      const full =
        'createdAt' in item
          ? (item as CrmCustomer)
          : (await listCustomers({ q: item.code, limit: 5 })).items.find((row) => row.id === item.id) || null;
      if (!full) {
        onToast(t('تعذر تحميل العميل الحالي', 'Unable to load the existing customer'));
        return;
      }
      setCustomer(full);
      setReused(true);
      setCandidates([]);
      const page = await listUnits({ customerId: full.id, limit: 50 });
      setExistingUnits(page.items);
      setUnits(
        page.items.map((unit) => ({
          key: unit.id,
          id: unit.id,
          saved: true,
          unitType: unit.unit_type,
          address: unit.address,
          areaName: unit.area_name || '',
          areaM2: unit.area_m2 || '',
          finishingStatus: unit.finishing_status || '',
          notes: unit.survey_notes || '',
        }))
      );
      setStep(2);
    } catch (err) {
      onToast(err instanceof Error ? err.message : t('تعذر التحميل', 'Unable to load'));
    } finally {
      setBusy(false);
    }
  };

  const saveCustomer = async (continueNext: boolean) => {
    if (customer) {
      if (continueNext) setStep(2);
      else {
        onToast(t('تم استخدام العميل الحالي', 'Existing customer selected'));
        onComplete(customer.id);
        close();
      }
      return;
    }
    const parsed = validateForm(customerSchema(t), form);
    if (parsed.errors) {
      setErrors(parsed.errors);
      return;
    }
    if (parsed.data.source === 'campaign' && !parsed.data.campaignId) {
      setErrors({ campaignId: t('الحملة الإعلانية مطلوبة', 'Advertising campaign is required') });
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const created = await createCustomer({
        ...parsed.data,
        extraPhones: parsed.data.extraPhone ? [{ phone: parsed.data.extraPhone }] : undefined,
        campaignId: parsed.data.source === 'campaign' ? parsed.data.campaignId : null,
      });
      setCustomer(created);
      setReused(false);
      if (continueNext) setStep(2);
      else {
        onToast(t('تم حفظ العميل', 'Customer saved'));
        onComplete(created.id);
        close();
      }
    } catch (err) {
      if (err instanceof DyarApiError && err.status === 409) {
        setCandidates(candidateList(err));
        onToast(t('يوجد عميل مطابق. اختر السجل الحالي أو أكّد أنه عميل مختلف.', 'A matching customer exists. Reuse it or confirm a different customer.'));
      } else {
        onToast(err instanceof Error ? err.message : t('تعذر الحفظ', 'Save failed'));
      }
    } finally {
      setBusy(false);
    }
  };

  const saveDifferentCustomer = async () => {
    const parsed = validateForm(customerSchema(t), form);
    if (parsed.errors) {
      setErrors(parsed.errors);
      return;
    }
    setBusy(true);
    try {
      const created = await createCustomer({
        ...parsed.data,
        extraPhones: parsed.data.extraPhone ? [{ phone: parsed.data.extraPhone }] : undefined,
        campaignId: parsed.data.source === 'campaign' ? parsed.data.campaignId : null,
        acknowledgeDuplicates: true,
      });
      setCustomer(created);
      setReused(false);
      setCandidates([]);
      setStep(2);
    } catch (err) {
      onToast(err instanceof Error ? err.message : t('تعذر الحفظ', 'Save failed'));
    } finally {
      setBusy(false);
    }
  };

  const saveUnits = async () => {
    if (!customer) return;
    for (const draft of units) {
      if (draft.saved && draft.id) continue;
      if (!draft.address.trim() || !draft.unitType) {
        setErrors({ [`unit-${draft.key}`]: t('نوع الوحدة والعنوان مطلوبان', 'Unit type and address are required') });
        return;
      }
    }
    setBusy(true);
    try {
      const next = await saveDraftsSequentially(
        units,
        (draft) =>
          createUnit({
            customerId: customer.id,
            address: draft.address.trim(),
            unitType: draft.unitType,
            areaName: draft.areaName || undefined,
            areaM2: draft.areaM2 || undefined,
            finishingStatus: draft.finishingStatus || undefined,
            surveyNotes: draft.notes || undefined,
          }),
        (saved) => setUnits(saved),
        async (draft, knownIds) => {
          const page = await listUnits({ customerId: customer.id, limit: 100 }, { skipCache: true });
          return identifyUncertainMutation(
            page.items,
            knownIds,
            (unit) => unitMutationFingerprint(unit, draft),
            (unit) => unit.address
          );
        }
      );
      setUnits(next);
      setErrors({});
      setStep(3);
    } catch (err) {
      if (err instanceof MutationReconcileError) {
        onToast(
          err.kind === 'ambiguous'
            ? t('تعذر تمييز الوحدة بعد انقطاع الحفظ. اختر السجل الصحيح أو أكّد أنه لم يُنشأ.', 'The unit could not be identified after an uncertain save. Choose the matching record or confirm it was not created.')
            : t('تعذر التحقق من حفظ الوحدة. أعد المحاولة فقط بعد تأكيد أنها لم تُنشأ.', 'The unit save could not be verified. Retry only after confirming it was not created.')
        );
      } else {
        onToast(err instanceof Error ? err.message : t('تعذر حفظ الوحدة', 'Unable to save unit'));
      }
    } finally {
      setBusy(false);
    }
  };

  const applyUnitToOpportunity = (draft: OpportunityDraft, unitKey: string): OpportunityDraft => {
    const unit = units.find((item) => item.key === unitKey);
    if (!unit) return { ...draft, unitKey };
    return {
      ...draft,
      unitKey,
      location: draft.location || unit.areaName || unit.address,
      area: draft.area || unit.areaM2,
      finishing: draft.finishing || unit.finishingStatus,
    };
  };

  const saveOpportunities = async () => {
    if (!customer) return;
    const pending = opportunities.filter((item) => !item.saved && (item.location.trim() || item.notes.trim() || item.unitKey));
    if (!pending.length) {
      setStep(4);
      return;
    }
    for (const draft of pending) {
      if (units.filter((item) => item.saved).length > 1 && !draft.unitKey) {
        setErrors({ [`opp-${draft.key}`]: t('اختر الوحدة المرتبطة بهذا الطلب', 'Select the unit for this request') });
        return;
      }
      if (!draft.location.trim() || !draft.area.trim() || !draft.finishing) {
        setErrors({
          [`opp-${draft.key}`]: t('الموقع والمساحة وحالة التشطيب مطلوبة للفرصة', 'Location, area, and finishing are required for the opportunity'),
        });
        return;
      }
      if (draft.source === 'campaign' && !draft.campaignId) {
        setErrors({ [`opp-${draft.key}`]: t('الحملة الإعلانية مطلوبة', 'Advertising campaign is required') });
        return;
      }
    }
    setBusy(true);
    try {
      const leads = [...createdLeads];
      const next = await saveDraftsSequentially(
        opportunities,
        async (draft) => {
          const unit = units.find((item) => item.key === draft.unitKey);
          const created = await createLead({
            customerId: customer.id,
            arLoc: draft.location,
            enLoc: draft.location,
            area: draft.area,
            arFinish: draft.finishing,
            enFinish: draft.finishing,
            source: draft.source || undefined,
            assignedUserId: draft.assignedUserId || undefined,
            campaignId: draft.source === 'campaign' ? draft.campaignId : null,
            unitId: unit?.id || undefined,
            notes: draft.notes || undefined,
          });
          leads.push(created);
          return created;
        },
        (saved) => setOpportunities(saved),
        async (draft, knownIds) => {
          const page = await listLeads({ customerId: customer.id, limit: 100 }, { skipCache: true });
          const unit = units.find((item) => item.key === draft.unitKey);
          return identifyUncertainMutation(
            page.items,
            knownIds,
            (lead) =>
              opportunityMutationFingerprint(lead, {
                customerId: customer.id,
                location: draft.location,
                area: draft.area,
                finishing: draft.finishing,
                unitId: unit?.id,
                source: draft.source,
                campaignId: draft.campaignId,
                assignedUserId: draft.assignedUserId,
              }),
            (lead) => lead.code || lead.ar_loc
          );
        },
        (draft) => Boolean(draft.location.trim())
      );
      setOpportunities(next);
      setCreatedLeads(leads);
      if (!followLeadKey) setFollowLeadKey(next.find((item) => item.id)?.key || '');
      setErrors({});
      setStep(4);
    } catch (err) {
      if (err instanceof MutationReconcileError) {
        onToast(
          err.kind === 'ambiguous'
            ? t('تعذر تمييز فرصة البيع بعد انقطاع الحفظ. اختر السجل الصحيح أو أكّد أنه لم يُنشأ.', 'The opportunity could not be identified after an uncertain save. Choose the matching record or confirm it was not created.')
            : t('تعذر التحقق من حفظ فرصة البيع. أعد المحاولة فقط بعد تأكيد أنها لم تُنشأ.', 'The opportunity save could not be verified. Retry only after confirming it was not created.')
        );
      } else {
        onToast(err instanceof Error ? err.message : t('تعذر حفظ فرصة البيع', 'Unable to save the sales opportunity'));
      }
    } finally {
      setBusy(false);
    }
  };

  const finish = async (scheduleFollow: boolean) => {
    if (!customer || submitting) return;
    if (scheduleFollow && followUpStarted(follow) && !followUpComplete(follow)) {
      setErrors({
        follow: t('أكمل تاريخ ووقت وملاحظات المتابعة قبل الجدولة', 'Complete the follow-up date, time, and notes before scheduling'),
      });
      return;
    }
    setSubmitting(true);
    setBusy(true);
    try {
      let followSaved = follow.saved;
      if (scheduleFollow && followUpComplete(follow) && !follow.saved) {
        const lead = opportunities.find((item) => item.key === followLeadKey && item.id) || opportunities.find((item) => item.id);
        if (!lead?.id) {
          onToast(t('جدولة المتابعة تتطلب فرصة بيع محفوظة', 'Scheduling a follow-up requires a saved opportunity'));
          setSubmitting(false);
          setBusy(false);
          return;
        }
        await scheduleLeadFollowUp(lead.id, {
          date: follow.date,
          note: follow.notes.trim(),
          time: follow.time || undefined,
          channel: follow.channel,
          assignedUserId: follow.assignedUserId || undefined,
        });
        followSaved = true;
        setFollow({ ...follow, saved: true });
      }
      const summary = intakeFinishSummary({
        reused,
        unitCount: units.filter((item) => item.saved).length,
        opportunityCount: opportunities.filter((item) => item.saved).length,
        followSaved,
        existingCustomer: t('عميل قائم', 'Existing customer'),
        newCustomer: t('عميل جديد', 'New customer'),
        units: t('وحدة', 'units'),
        opportunities: t('فرصة', 'opportunities'),
        followScheduled: t('متابعة مجدولة', 'Follow-up scheduled'),
        noFollow: t('بدون متابعة', 'No follow-up'),
      });
      setOutcome(summary);
      onToast(summary);
      onComplete(customer.id);
      close();
    } catch (err) {
      onToast(err instanceof Error ? err.message : t('تعذر إنهاء التسجيل', 'Unable to finish intake'));
    } finally {
      setBusy(false);
      setSubmitting(false);
    }
  };

  const unitChoices = useMemo(
    () => units.filter((item) => item.saved || item.address).map((item) => ({ value: item.key, label: item.address || item.unitType || item.key })),
    [units]
  );

  const steps = [
    { id: 1 as const, ar: 'بيانات العميل', en: 'Customer' },
    { id: 2 as const, ar: 'الوحدات العقارية', en: 'Units' },
    { id: 3 as const, ar: 'طلب العميل', en: 'Request' },
    { id: 4 as const, ar: 'المتابعة', en: 'Follow-up' },
  ];

  return (
    <Drawer
      open={open}
      onClose={close}
      wide
      title={t('تسجيل طلب عميل', 'Customer intake')}
      description={t('مسار واحد لتسجيل العميل والوحدة والطلب والمتابعة دون التنقل بين الصفحات.', 'One path to register the customer, unit, request, and follow-up.')}
      closeLabel={t('إغلاق', 'Close')}
      footer={
        step === 1 ? (
          <Cluster>
            <Button variant="outline" onClick={close} disabled={busy}>
              {t('إلغاء', 'Cancel')}
            </Button>
            {can('customers.create') ? (
              <Button variant="outline" onClick={() => void saveCustomer(false)} disabled={busy}>
                {t('حفظ العميل فقط', 'Save customer only')}
              </Button>
            ) : null}
            <Button onClick={() => void saveCustomer(true)} disabled={busy}>
              {t('حفظ والمتابعة', 'Save and continue')}
            </Button>
          </Cluster>
        ) : step === 2 ? (
          <Cluster>
            <Button variant="outline" onClick={() => setStep(1)} disabled={busy}>
              {t('رجوع', 'Back')}
            </Button>
            <Button variant="outline" onClick={() => setStep(3)} disabled={busy}>
              {t('تخطي', 'Skip')}
            </Button>
            <Button onClick={() => void saveUnits()} disabled={busy}>
              {t('حفظ والمتابعة', 'Save and continue')}
            </Button>
          </Cluster>
        ) : step === 3 ? (
          <Cluster>
            <Button variant="outline" onClick={() => setStep(2)} disabled={busy}>
              {t('رجوع', 'Back')}
            </Button>
            <Button variant="outline" onClick={() => setStep(4)} disabled={busy}>
              {t('تخطي', 'Skip')}
            </Button>
            <Button onClick={() => void saveOpportunities()} disabled={busy || !can('leads.create')}>
              {t('حفظ والمتابعة', 'Save and continue')}
            </Button>
          </Cluster>
        ) : (
          <Cluster>
            <Button variant="outline" onClick={() => setStep(3)} disabled={busy}>
              {t('رجوع', 'Back')}
            </Button>
            <Button variant="outline" onClick={() => void finish(false)} disabled={busy || submitting}>
              {t('تخطي إنهاء', 'Skip and finish')}
            </Button>
            <Button onClick={() => void finish(true)} disabled={busy || submitting}>
              {t('إنهاء وفتح ملف العميل', 'Finish and open profile')}
            </Button>
          </Cluster>
        )
      }
    >
      <FieldErrorsProvider errors={errors}>
        <ol className="mb-4 flex flex-wrap gap-2">
          {steps.map((item) => (
            <li
              key={item.id}
              className={`rounded-full px-3 py-1 font-label text-label-sm ${
                step === item.id ? 'bg-primary text-on-primary' : step > item.id ? 'bg-primary-container text-on-primary-container' : 'bg-surface-container text-on-surface-variant'
              }`}
            >
              {item.id}. {lang === 'ar' ? item.ar : item.en}
            </li>
          ))}
        </ol>

        {step === 1 ? (
          <FormSection title={t('بيانات العميل', 'Customer details')}>
            <TextField required label={t('الاسم الكامل', 'Full name')} value={form.fullName} onChange={(event) => setForm({ ...form, fullName: event.target.value })} disabled={Boolean(customer)} />
            <PhoneField required label={t('الهاتف الأساسي', 'Primary phone')} value={form.phone} onChange={(value) => setForm({ ...form, phone: value })} disabled={Boolean(customer)} />
            <PhoneField label={t('هاتف إضافي', 'Additional phone')} hint={optional} value={form.extraPhone} onChange={(value) => setForm({ ...form, extraPhone: value })} disabled={Boolean(customer)} />
            <TextField label={t('البريد', 'Email')} hint={optional} value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} disabled={Boolean(customer)} />
            <ComboboxField
              label={t('تصنيف العميل', 'Customer classification')}
              optionalLabel={optional}
              value={form.customerType}
              onChange={(value) => setForm({ ...form, customerType: value })}
              options={types}
              placeholder={t('اختر التصنيف', 'Select classification')}
              searchPlaceholder={t('بحث', 'Search')}
              emptyText={t('لا نتائج', 'No matches')}
              disabled={Boolean(customer)}
            />
            <ComboboxField
              label={t('مصدر الوصول', 'Acquisition source')}
              optionalLabel={optional}
              value={form.source}
              onChange={(value) => setForm({ ...form, source: value, campaignId: value === 'campaign' ? form.campaignId : '' })}
              options={sources}
              placeholder={t('اختر المصدر', 'Select source')}
              searchPlaceholder={t('بحث', 'Search')}
              emptyText={t('لا نتائج', 'No matches')}
              disabled={Boolean(customer)}
            />
            {form.source === 'campaign' ? (
              <ComboboxField
                required
                label={t('الحملة الإعلانية', 'Advertising campaign')}
                value={form.campaignId}
                onChange={(value) => setForm({ ...form, campaignId: value })}
                onSearch={searchCampaigns}
                options={campaigns.map((item) => ({ value: item.id, label: item.name, hint: item.code }))}
                placeholder={t('اختر الحملة', 'Select campaign')}
                searchPlaceholder={t('بحث', 'Search')}
                emptyText={t('لا نتائج', 'No matches')}
                disabled={Boolean(customer)}
              />
            ) : null}
            <AssigneeField
              name="assignedUserId"
              label={t('موظف المبيعات', 'Sales employee')}
              value={form.assignedUserId}
              onChange={(value) => setForm({ ...form, assignedUserId: value })}
              assignees={assignees}
              lang={lang}
              loading={assigneesLoading}
              error={assigneesError}
            />
            <TextAreaField label={t('ملاحظات', 'Notes')} hint={optional} rows={3} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} disabled={Boolean(customer)} />
            {customer ? (
              <p className="rounded-md border border-outline-variant bg-surface-subtle p-3 font-body text-body-sm">
                {t('يتم استخدام العميل', 'Using customer')} {customer.fullName} · {customer.code}
              </p>
            ) : null}
            {candidates.length ? (
              <div className="rounded-md border border-warning-container bg-warning-container/30 p-3">
                <p className="font-label text-label-md">{t('عملاء مطابقون', 'Matching customers')}</p>
                {candidates.map((item) => (
                  <div key={item.id} className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="font-body text-body-sm">
                      {item.fullName} · {item.code} · <span dir="ltr">{item.phone}</span>
                    </span>
                    <Button size="sm" variant="outline" onClick={() => void adoptCustomer(item)} disabled={busy}>
                      {t('متابعة بهذا العميل', 'Continue with this customer')}
                    </Button>
                  </div>
                ))}
                {can('customers.create') ? (
                  <Button className="mt-3" size="sm" variant="outline" onClick={() => void saveDifferentCustomer()} disabled={busy}>
                    {t('تأكيد أنه عميل مختلف', 'Confirm a different customer')}
                  </Button>
                ) : null}
              </div>
            ) : null}
          </FormSection>
        ) : null}

        {step === 2 ? (
          <FormSection title={t('الوحدات العقارية', 'Property units')} meta={customer?.fullName}>
            {existingUnits.length ? (
              <p className="font-body text-body-sm text-on-surface-variant">
                {t('وحدات قائمة لهذا العميل يمكن اختيارها أو إضافة وحدات جديدة.', 'Existing units for this customer can be reused, or new units can be added.')}
              </p>
            ) : null}
            {units.map((draft, index) => (
              <div key={draft.key} className="rounded-md border border-outline-variant p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="font-label text-label-md">
                    {draft.saved ? t('وحدة محفوظة', 'Saved unit') : t('مسودة وحدة', 'Unit draft')} {index + 1}
                  </p>
                  {!draft.saved ? (
                    <Button size="sm" variant="ghost" onClick={() => setUnits(units.filter((item) => item.key !== draft.key))}>
                      {t('حذف المسودة', 'Remove draft')}
                    </Button>
                  ) : null}
                </div>
                <div className="grid gap-3">
                  <ComboboxField
                    required
                    label={t('نوع الوحدة', 'Unit type')}
                    value={draft.unitType}
                    onChange={(value) => setUnits(units.map((item) => (item.key === draft.key ? { ...item, unitType: value } : item)))}
                    options={unitTypes}
                    placeholder={t('اختر النوع', 'Select type')}
                    searchPlaceholder={t('بحث', 'Search')}
                    emptyText={t('لا نتائج', 'No matches')}
                    disabled={draft.saved}
                  />
                  <TextField
                    required
                    label={t('العنوان', 'Address')}
                    value={draft.address}
                    onChange={(event) => setUnits(units.map((item) => (item.key === draft.key ? { ...item, address: event.target.value } : item)))}
                    disabled={draft.saved}
                  />
                  <TextField
                    label={t('المنطقة / الحي', 'Location / district')}
                    hint={optional}
                    value={draft.areaName}
                    onChange={(event) => setUnits(units.map((item) => (item.key === draft.key ? { ...item, areaName: event.target.value } : item)))}
                    disabled={draft.saved}
                  />
                  <NumberField
                    label={t('المساحة', 'Area')}
                    hint={optional}
                    value={draft.areaM2}
                    onChange={(value) => setUnits(units.map((item) => (item.key === draft.key ? { ...item, areaM2: value } : item)))}
                  />
                  <ComboboxField
                    label={t('حالة التشطيب الحالية', 'Current finishing')}
                    hint={optional}
                    value={draft.finishingStatus}
                    onChange={(value) => setUnits(units.map((item) => (item.key === draft.key ? { ...item, finishingStatus: value } : item)))}
                    options={finishing}
                    placeholder={t('اختر الحالة', 'Select condition')}
                    searchPlaceholder={t('بحث', 'Search')}
                    emptyText={t('لا نتائج', 'No matches')}
                    disabled={draft.saved}
                  />
                  <TextAreaField
                    label={t('ملاحظات', 'Notes')}
                    hint={optional}
                    rows={2}
                    value={draft.notes}
                    onChange={(event) => setUnits(units.map((item) => (item.key === draft.key ? { ...item, notes: event.target.value } : item)))}
                    disabled={draft.saved}
                  />
                  {draft.retryBlocked && !draft.saved ? (
                    <div className="rounded-md border border-warning-container bg-warning-container/30 p-3">
                      <p className="font-label text-label-md">
                        {t('يلزم مطابقة يدوية قبل إعادة حفظ هذه الوحدة', 'This unit must be matched manually before saving again')}
                      </p>
                      {(draft.reconcileCandidates || []).map((item) => (
                        <div key={item.id} className="mt-2 flex flex-wrap items-center justify-between gap-2">
                          <span className="font-body text-body-sm">{item.label}</span>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              setUnits(
                                units.map((row) =>
                                  row.key === draft.key ? { ...row, id: item.id, saved: true, retryBlocked: false, reconcileCandidates: [] } : row
                                )
                              )
                            }
                          >
                            {t('استخدام هذا السجل', 'Use this record')}
                          </Button>
                        </div>
                      ))}
                      <Button
                        className="mt-3"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          setUnits(
                            units.map((row) =>
                              row.key === draft.key ? { ...row, retryBlocked: false, reconcileCandidates: [] } : row
                            )
                          )
                        }
                      >
                        {t('تأكيد أنه لم يُنشأ', 'Confirm it was not created')}
                      </Button>
                    </div>
                  ) : null}
                </div>
              </div>
            ))}
            {can('customers.update') ? (
              <Button variant="outline" onClick={() => setUnits([...units, emptyUnit()])}>
                {t('إضافة وحدة', 'Add unit')}
              </Button>
            ) : null}
            {units.filter((item) => item.saved).length ? (
              <p className="font-caption text-[12px] text-on-surface-variant">
                {units
                  .filter((item) => item.saved)
                  .map((item) => `${lookupLabel(lookups, 'unit_type', item.unitType, lang)} · ${item.address}`)
                  .join(' · ')}
              </p>
            ) : null}
          </FormSection>
        ) : null}

        {step === 3 ? (
          <FormSection title={t('طلب العميل / فرصة البيع', 'Customer request / opportunity')} meta={customer?.fullName}>
            {opportunities.map((draft, index) => (
              <div key={draft.key} className="rounded-md border border-outline-variant p-3">
                <div className="mb-2 flex items-center justify-between">
                  <p className="font-label text-label-md">
                    {draft.saved ? t('طلب محفوظ', 'Saved request') : t('طلب', 'Request')} {index + 1}
                  </p>
                  {!draft.saved && opportunities.length > 1 ? (
                    <Button size="sm" variant="ghost" onClick={() => setOpportunities(opportunities.filter((item) => item.key !== draft.key))}>
                      {t('حذف', 'Remove')}
                    </Button>
                  ) : null}
                </div>
                <div className="grid gap-3">
                  <TextField label={t('العميل', 'Customer')} value={customer?.fullName || ''} disabled />
                  {unitChoices.length ? (
                    <ComboboxField
                      label={t('الوحدة المرتبطة', 'Related unit')}
                      value={draft.unitKey}
                      onChange={(value) =>
                        setOpportunities(opportunities.map((item) => (item.key === draft.key ? applyUnitToOpportunity(item, value) : item)))
                      }
                      options={unitChoices}
                      placeholder={t('اختر الوحدة', 'Select unit')}
                      searchPlaceholder={t('بحث', 'Search')}
                      emptyText={t('لا نتائج', 'No matches')}
                      disabled={draft.saved}
                    />
                  ) : null}
                  <TextField
                    required
                    label={t('الموقع', 'Location')}
                    value={draft.location}
                    onChange={(event) => setOpportunities(opportunities.map((item) => (item.key === draft.key ? { ...item, location: event.target.value } : item)))}
                    disabled={draft.saved}
                  />
                  <NumberField
                    required
                    label={t('المساحة', 'Area')}
                    value={draft.area}
                    onChange={(value) => setOpportunities(opportunities.map((item) => (item.key === draft.key ? { ...item, area: value } : item)))}
                  />
                  <ComboboxField
                    required
                    label={t('التشطيب المطلوب / الحالي', 'Requested / current finishing')}
                    value={draft.finishing}
                    onChange={(value) => setOpportunities(opportunities.map((item) => (item.key === draft.key ? { ...item, finishing: value } : item)))}
                    options={finishing}
                    placeholder={t('اختر الحالة', 'Select condition')}
                    searchPlaceholder={t('بحث', 'Search')}
                    emptyText={t('لا نتائج', 'No matches')}
                    disabled={draft.saved}
                  />
                  <ComboboxField
                    label={t('مصدر فرصة البيع', 'Opportunity acquisition')}
                    hint={optional}
                    value={draft.source}
                    onChange={(value) =>
                      setOpportunities(
                        opportunities.map((item) => (item.key === draft.key ? { ...item, source: value, campaignId: value === 'campaign' ? item.campaignId : '' } : item))
                      )
                    }
                    options={sources}
                    placeholder={t('لا تغيير لمصدر العميل', 'Leave customer acquisition unchanged')}
                    searchPlaceholder={t('بحث', 'Search')}
                    emptyText={t('لا نتائج', 'No matches')}
                    disabled={draft.saved}
                  />
                  {draft.source === 'campaign' ? (
                    <ComboboxField
                      required
                      label={t('حملة فرصة البيع', 'Opportunity campaign')}
                      value={draft.campaignId}
                      onChange={(value) => setOpportunities(opportunities.map((item) => (item.key === draft.key ? { ...item, campaignId: value } : item)))}
                      onSearch={searchCampaigns}
                      options={campaigns.map((item) => ({ value: item.id, label: item.name, hint: item.code }))}
                      placeholder={t('اختر الحملة', 'Select campaign')}
                      searchPlaceholder={t('بحث', 'Search')}
                      emptyText={t('لا نتائج', 'No matches')}
                      disabled={draft.saved}
                    />
                  ) : null}
                  <AssigneeField
                    name={`assigned-${draft.key}`}
                    label={t('المسؤول', 'Responsible employee')}
                    value={draft.assignedUserId}
                    onChange={(value) => setOpportunities(opportunities.map((item) => (item.key === draft.key ? { ...item, assignedUserId: value } : item)))}
                    assignees={assignees}
                    lang={lang}
                    loading={assigneesLoading}
                    error={assigneesError}
                  />
                  <TextAreaField
                    label={t('تفاصيل الطلب', 'Request notes')}
                    hint={optional}
                    rows={3}
                    value={draft.notes}
                    onChange={(event) => setOpportunities(opportunities.map((item) => (item.key === draft.key ? { ...item, notes: event.target.value } : item)))}
                    disabled={draft.saved}
                  />
                  {draft.retryBlocked && !draft.saved ? (
                    <div className="rounded-md border border-warning-container bg-warning-container/30 p-3">
                      <p className="font-label text-label-md">
                        {t('يلزم مطابقة يدوية قبل إعادة حفظ هذه الفرصة', 'This opportunity must be matched manually before saving again')}
                      </p>
                      {(draft.reconcileCandidates || []).map((item) => (
                        <div key={item.id} className="mt-2 flex flex-wrap items-center justify-between gap-2">
                          <span className="font-body text-body-sm">{item.label}</span>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              setOpportunities(
                                opportunities.map((row) =>
                                  row.key === draft.key ? { ...row, id: item.id, saved: true, retryBlocked: false, reconcileCandidates: [] } : row
                                )
                              )
                            }
                          >
                            {t('استخدام هذا السجل', 'Use this record')}
                          </Button>
                        </div>
                      ))}
                      <Button
                        className="mt-3"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          setOpportunities(
                            opportunities.map((row) =>
                              row.key === draft.key ? { ...row, retryBlocked: false, reconcileCandidates: [] } : row
                            )
                          )
                        }
                      >
                        {t('تأكيد أنه لم يُنشأ', 'Confirm it was not created')}
                      </Button>
                    </div>
                  ) : null}
                </div>
              </div>
            ))}
            {can('leads.create') ? (
              <Button variant="outline" onClick={() => setOpportunities([...opportunities, emptyOpportunity(units[0]?.key || '')])}>
                {t('طلب إضافي', 'Additional request')}
              </Button>
            ) : null}
          </FormSection>
        ) : null}

        {step === 4 ? (
          <FormSection title={t('المتابعة والموعد', 'Follow-up and appointment')}>
            <div className="rounded-md border border-outline-variant bg-surface-subtle p-3 font-body text-body-sm">
              <p>
                {t('العميل', 'Customer')}: {customer?.fullName} · {customer?.code}
              </p>
              <p>
                {t('الوحدات', 'Units')}:{' '}
                {units.filter((item) => item.saved).map((item) => `${item.address} (${formatArea(item.areaM2, lang)})`).join('، ') || t('لا وحدات محفوظة', 'No saved units')}
              </p>
              <p>
                {t('الفرص', 'Opportunities')}: {opportunities.filter((item) => item.saved).length || t('لم تُحفظ فرص', 'No saved opportunities')}
              </p>
            </div>
            {opportunities.some((item) => item.saved) ? (
              <>
                <ComboboxField
                  label={t('فرصة البيع المرتبطة', 'Related opportunity')}
                  value={followLeadKey}
                  onChange={setFollowLeadKey}
                  options={opportunities.filter((item) => item.id).map((item) => ({ value: item.key, label: item.location || item.id || item.key }))}
                  placeholder={t('اختر الفرصة', 'Select opportunity')}
                  searchPlaceholder={t('بحث', 'Search')}
                  emptyText={t('لا نتائج', 'No matches')}
                />
                <AssigneeField
                  name="followAssigned"
                  label={t('الموظف المعيّن', 'Assigned employee')}
                  value={follow.assignedUserId}
                  onChange={(value) => setFollow({ ...follow, assignedUserId: value })}
                  assignees={assignees}
                  lang={lang}
                  loading={assigneesLoading}
                  error={assigneesError}
                />
                <DatePickerField label={t('التاريخ', 'Date')} value={follow.date} onChange={(value) => setFollow({ ...follow, date: value })} />
                <TimePickerField
                  label={t('الوقت', 'Time')}
                  optionalLabel={followUpStarted(follow) ? undefined : optional}
                  value={follow.time}
                  onChange={(value) => setFollow({ ...follow, time: value })}
                />
                <ComboboxField
                  label={t('طريقة التواصل', 'Communication method')}
                  value={follow.channel}
                  onChange={(value) => setFollow({ ...follow, channel: value })}
                  options={channelOptions(lang)}
                  placeholder={t('اختر الطريقة', 'Select method')}
                  searchPlaceholder={t('بحث', 'Search')}
                  emptyText={t('لا نتائج', 'No matches')}
                />
                <TextAreaField
                  label={t('ملاحظات المتابعة', 'Follow-up notes')}
                  rows={3}
                  value={follow.notes}
                  onChange={(event) => setFollow({ ...follow, notes: event.target.value })}
                />
              </>
            ) : (
              <p className="font-body text-body-sm text-on-surface-variant">
                {t('لا توجد فرصة بيع محفوظة لجدولة متابعة. يمكن إنهاء التسجيل الآن.', 'No saved opportunity is available for a follow-up. You can finish intake now.')}
              </p>
            )}
            {errors.follow ? <p className="font-body text-body-sm text-danger">{errors.follow}</p> : null}
            {outcome ? <p className="font-label text-label-md">{outcome}</p> : null}
          </FormSection>
        ) : null}
      </FieldErrorsProvider>
    </Drawer>
  );
}
