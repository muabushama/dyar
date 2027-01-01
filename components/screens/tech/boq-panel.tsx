'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, DataTable, ErrorState, Skeleton, Surface } from '@/components/ui';
import { isAccessDenied } from '@/lib/dyar-api';
import { queryCacheIdentity } from '@/lib/query-cache';
import { getSyncEpoch } from '@/lib/sync/session-epoch';
import { useResourceSync } from '@/lib/sync/use-resource-sync';
import { RESOURCE_FAMILIES } from '@/lib/sync/registry';
import type { Lang } from '@/lib/dyar-types';
import { matchesTechRecord } from '@/lib/tech-record';
import {
  approveTechBoq,
  cloneTechBoq,
  deleteTechBoqLine,
  getTechBoq,
  handoffTechBoq,
  listTechBoqs,
  listTechUom,
  submitTechBoq,
  upsertTechBoqLine,
  type TechBoqDetail,
  type TechBoqLine,
  type TechBoqRow,
} from '@/lib/tech-api';
import type { TechUom } from '@/lib/tech-types';
import { boqStatusLabel, formatQuantity, formatQuantityTotals } from '@/lib/tech-labels';
import { BackLink, PageIntro, TechPager, TechStatus, TechToolbar, later, tFor, useDebouncedSearch } from './tech-ui';

type LineDraft = { description: string; quantity: string; work_category: string; uomId: string };

function draftFrom(line: TechBoqLine): LineDraft {
  return {
    description: line.description || '',
    quantity: line.quantity || '',
    work_category: line.work_category || '',
    uomId: line.uom_id || '',
  };
}

export function TechBoqPanel({
  lang,
  visible,
  recordId,
  projectId,
  can,
  fmtDate,
  drawerDirty,
  onOpenList,
  onOpenRecord,
  onCreate,
  onAddLine,
  onToast,
}: {
  lang: Lang;
  visible: boolean;
  recordId: string | null;
  projectId: string | null;
  can: (code: string) => boolean;
  fmtDate: (iso: string) => string;
  drawerDirty?: boolean;
  onOpenList: () => void;
  onOpenRecord: (id: string) => void;
  onCreate: () => void;
  onAddLine: () => void;
  onToast: (msg: string, tone?: 'success' | 'danger') => void;
}) {
  const t = tFor(lang);
  const tRef = useRef(t);
  tRef.current = t;
  const { search, onSearch, q } = useDebouncedSearch();
  const [rows, setRows] = useState<TechBoqRow[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [detail, setDetail] = useState<TechBoqDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [edits, setEdits] = useState<Record<string, LineDraft>>({});
  const [uom, setUom] = useState<TechUom[]>([]);
  const gen = useRef(0);
  const sessionKey = `${recordId || 'list'}:${projectId || ''}:${queryCacheIdentity()}`;
  const boq = detail?.boq;
  const live = matchesTechRecord(recordId, boq?.id, boq?.code);
  const cellDirty = Object.keys(edits).length > 0;

  const load = useCallback(
    async (fresh = false) => {
      const n = ++gen.current;
      const epoch = getSyncEpoch();
      const identity = queryCacheIdentity();
      const translate = tRef.current;
      setError(null);
      const init = fresh ? { skipCache: true } : {};
      try {
        if (recordId) {
          const next = await getTechBoq(recordId, init);
          if (n !== gen.current || epoch !== getSyncEpoch() || identity !== queryCacheIdentity()) return;
          if (!matchesTechRecord(recordId, next.boq?.id, next.boq?.code)) {
            setDetail(null);
            setError(translate('المقايسة غير موجودة', 'BOQ not found'));
            return;
          }
          setDetail(next);
          setEdits({});
        } else {
          const next = await listTechBoqs({ q, limit: 25, offset, projectId: projectId || undefined }, init);
          if (n !== gen.current || epoch !== getSyncEpoch() || identity !== queryCacheIdentity()) return;
          setRows(next.items);
          setTotal(next.total);
          setDetail(null);
        }
      } catch (err) {
        if (n !== gen.current) return;
        setDetail(null);
        if (isAccessDenied(err)) setError(translate('غير مصرح', 'Forbidden'));
        else setError(err instanceof Error ? err.message : translate('تعذر التحميل', 'Unable to load'));
      } finally {
        if (n === gen.current) setLoading(false);
      }
    },
    [offset, projectId, q, recordId]
  );

  useEffect(() => {
    if (!visible) return;
    setLoading(true);
    if (recordId) setDetail(null);
    return later(() => void load());
  }, [visible, load, sessionKey, recordId]);

  useEffect(() => {
    if (!visible || !recordId) return;
    void listTechUom().then((data) => setUom(data.items || [])).catch(() => setUom([]));
  }, [recordId, visible]);

  useResourceSync([RESOURCE_FAMILIES.techBoq], {
    visible,
    dirty: Boolean(drawerDirty) || cellDirty,
    onInvalidate: ({ fresh }) => void load(fresh),
    onConflict: () =>
      onToast(
        t('تم تحديث السجل من موظف آخر. احفظ مسودتك قبل إعادة التحميل.', 'Another employee updated this record. Keep your draft, then reload to inspect the latest version.'),
        'danger'
      ),
  });

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    if (busy || !live) return;
    setBusy(true);
    try {
      await fn();
      onToast(ok);
    } catch (err) {
      onToast(err instanceof Error ? err.message : t('فشلت العملية', 'Action failed'), 'danger');
    } finally {
      setBusy(false);
    }
  };

  const lines = detail?.lines || [];
  const grouped = useMemo(() => {
    const map = new Map<string, typeof lines>();
    for (const line of lines) {
      const key = line.work_category || t('بدون تصنيف', 'Uncategorized');
      const list = map.get(key) || [];
      list.push(line);
      map.set(key, list);
    }
    return [...map.entries()];
  }, [lines, t]);

  const patch = (line: TechBoqLine, next: Partial<LineDraft>) => {
    setEdits((current) => ({ ...current, [line.id]: { ...draftFrom(line), ...current[line.id], ...next } }));
  };

  const saveLine = async (line: TechBoqLine, override?: Partial<LineDraft>) => {
    if (!live || !boq || busy) return;
    const next = { ...draftFrom(line), ...edits[line.id], ...override };
    const uomId = next.uomId || line.uom_id;
    if (!uomId) {
      onToast(t('اختر وحدة القياس', 'Select a unit of measure'), 'danger');
      return;
    }
    setBusy(true);
    try {
      await upsertTechBoqLine(boq.id, {
        id: line.id,
        description: next.description,
        quantity: next.quantity,
        uomId,
        workCategory: next.work_category,
        quantitySource: line.measurement_basis || 'manual',
      });
      setEdits((current) => {
        const copy = { ...current };
        delete copy[line.id];
        return copy;
      });
      onToast(t('حُفظ البند', 'Line saved'));
    } catch (err) {
      onToast(err instanceof Error ? err.message : t('فشلت العملية', 'Action failed'), 'danger');
    } finally {
      setBusy(false);
    }
  };

  if (error) return <ErrorState message={error} />;
  if (loading && !rows.length && !detail) return <Skeleton className="h-40" />;

  if (recordId && live && detail && boq?.id) {
    const draft = boq.status === 'draft';
    const review = boq.status === 'in_review';
    const approved = boq.status === 'approved';
    const editable = can('boq.update') && draft;
    return (
      <div className="flex flex-col gap-4">
        <BackLink onClick={onOpenList}>{t('كل المقايسات', 'All BOQs')}</BackLink>
        <PageIntro
          title={boq.code}
          description={`${boq.project_code || ''} · ${t('نسخة', 'Version')} ${boq.version_no ?? '—'}`}
          count={boqStatusLabel(boq.status, lang)}
          actions={
            <div className="flex flex-wrap gap-2">
              {editable ? (
                <Button size="sm" onClick={onAddLine}>{t('إضافة بند', 'Add line')}</Button>
              ) : null}
              {editable ? (
                <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(() => submitTechBoq(boq.id), t('أُرسلت للمراجعة', 'Submitted'))}>{t('إرسال للمراجعة', 'Submit')}</Button>
              ) : null}
              {can('boq.approve') && review ? (
                <Button size="sm" disabled={busy} onClick={() => void run(() => approveTechBoq(boq.id), t('اعتمدت', 'Approved'))}>{t('اعتماد فني', 'Approve')}</Button>
              ) : null}
              {can('boq.update') ? (
                <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(() => cloneTechBoq(boq.id), t('نُسخت نسخة جديدة', 'Cloned'))}>{t('نسخ نسخة جديدة', 'Clone')}</Button>
              ) : null}
              {can('boq.approve') && approved ? (
                <Button size="sm" disabled={busy} onClick={() => void run(() => handoffTechBoq(boq.id), t('سُلمت للتسعير', 'Handed off'))}>{t('تسليم للتسعير', 'Handoff')}</Button>
              ) : null}
            </div>
          }
        />
        <Surface className="p-4">
          <p className="font-label text-label-md">{t('مجاميع وحدات القياس', 'Totals by unit of measure')}</p>
          <p className="font-headline text-headline-sm tabular-nums" dir="ltr">{formatQuantityTotals(detail.quantityTotals || [], lang)}</p>
          {detail.financialsVisible ? (
            <p className="mt-1 font-caption text-caption text-success">{t('العرض المالي مصرح', 'Financial view authorized')}</p>
          ) : (
            <p className="mt-1 font-caption text-caption text-on-surface-variant">{t('لا أسعار في هذه الشاشة', 'No prices on this screen')}</p>
          )}
          {!draft ? (
            <p className="mt-1 font-caption text-caption text-on-surface-variant">{t('النسخ المعتمدة للعرض فقط. انسخ نسخة جديدة للتعديل.', 'Approved history is read-only. Clone a new version to edit.')}</p>
          ) : null}
        </Surface>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
          <div className="dyar-sheet-wrap lg:col-span-4 overflow-auto rounded-md border border-outline-variant">
            <table className="dyar-sheet w-full min-w-[880px] text-start font-body text-body-sm">
              <thead className="bg-surface-subtle">
                <tr>
                  <th className="px-3 py-2 font-label">{t('التصنيف', 'Category')}</th>
                  <th className="dyar-desc px-3 py-2 font-label">{t('الوصف', 'Description')}</th>
                  <th className="px-3 py-2 font-label">{t('المنتج', 'Product')}</th>
                  <th className="dyar-num px-3 py-2 font-label" dir="ltr">{t('الكمية', 'Qty')}</th>
                  <th className="px-3 py-2 font-label">{t('وحدة القياس', 'UoM')}</th>
                  <th className="px-3 py-2 font-label" />
                </tr>
              </thead>
              <tbody>
                {grouped.map(([category, items]) =>
                  items.map((line, index) => {
                    const value = edits[line.id] || draftFrom(line);
                    return (
                      <tr key={line.id} className="border-t border-outline-variant">
                        <td className="px-2 py-1">
                          {editable ? (
                            <input
                              className="h-9 w-full rounded border border-outline-variant bg-surface px-2"
                              value={index === 0 || edits[line.id] ? value.work_category : ''}
                              onChange={(event) => patch(line, { work_category: event.target.value })}
                              onBlur={() => void saveLine(line)}
                              aria-label={t('التصنيف', 'Category')}
                            />
                          ) : (
                            index === 0 ? category : ''
                          )}
                        </td>
                        <td className="dyar-desc px-2 py-1">
                          {editable ? (
                            <input
                              className="h-10 min-h-10 w-full rounded border border-outline-variant bg-surface px-2"
                              value={value.description}
                              onChange={(event) => patch(line, { description: event.target.value })}
                              onBlur={() => void saveLine(line)}
                              aria-label={t('الوصف', 'Description')}
                            />
                          ) : (
                            line.description
                          )}
                        </td>
                        <td className="px-3 py-2">{line.product_name || '—'}</td>
                        <td className="px-2 py-1">
                          {editable ? (
                            <input
                              className="h-9 w-24 rounded border border-outline-variant bg-surface px-2 tabular-nums"
                              dir="ltr"
                              value={value.quantity}
                              onChange={(event) => patch(line, { quantity: event.target.value })}
                              onBlur={() => void saveLine(line)}
                              aria-label={t('الكمية', 'Qty')}
                            />
                          ) : (
                            <span className="tabular-nums" dir="ltr">{formatQuantity(line.quantity, line.uom_code)}</span>
                          )}
                        </td>
                        <td className="px-2 py-1">
                          {editable ? (
                            <select
                              className="h-9 rounded border border-outline-variant bg-surface px-2"
                              value={value.uomId}
                              onChange={(event) => {
                                const uomId = event.target.value;
                                patch(line, { uomId });
                                void saveLine(line, { uomId });
                              }}
                              aria-label={t('وحدة القياس', 'UoM')}
                            >
                              {uom.map((item) => (
                                <option key={item.id} value={item.id}>{item.code}</option>
                              ))}
                            </select>
                          ) : (
                            line.uom_code
                          )}
                        </td>
                        <td className="px-3 py-2">
                          {editable ? (
                            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => deleteTechBoqLine(boq.id, line.id), t('حُذف البند', 'Line deleted'))}>{t('حذف', 'Delete')}</Button>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <Surface className="p-4">
            <h3 className="mb-2 font-headline text-headline-sm">{t('سجل النسخ', 'Version history')}</h3>
            {(detail.versions || []).map((row) => (
              <button key={row.id} type="button" className="mb-2 flex w-full items-center justify-between rounded border border-outline-variant p-2 text-start" onClick={() => onOpenRecord(row.code || row.id)}>
                <span className="font-mono text-caption" dir="ltr">V{row.version_no} · {row.code}</span>
                <TechStatus code={row.status} label={boqStatusLabel(row.status, lang)} />
              </button>
            ))}
            {detail.versions?.[0]?.created_at ? (
              <p className="font-caption text-caption text-on-surface-variant">{fmtDate(detail.versions[0].created_at)}</p>
            ) : null}
          </Surface>
        </div>
      </div>
    );
  }

  if (recordId && !loading && !live) {
    return <ErrorState message={t('المقايسة غير موجودة', 'BOQ not found')} />;
  }

  return (
    <div className="flex flex-col gap-4">
      <PageIntro
        title={t('حصر الكميات والمقايسات', 'Quantity takeoff & BOQ')}
        description={t('محرر بنود مجمّع حسب التصنيف', 'Grouped line editor')}
        actions={can('boq.update') ? <Button size="sm" onClick={onCreate}>{t('إنشاء مقايسة', 'Create BOQ')}</Button> : null}
      />
      <TechToolbar search={search} onSearch={(value) => { onSearch(value); setOffset(0); }} searchLabel={t('بحث بالكود', 'Search code')} />
      <DataTable
        rows={rows}
        rowKey={(row) => row.id}
        empty={t('لا مقايسات', 'No BOQs')}
        columns={[
          { key: 'code', header: t('الكود', 'Code'), render: (row) => (
            <button type="button" className="font-mono text-info underline" dir="ltr" onClick={() => onOpenRecord(row.code || row.id)}>{row.code}</button>
          ) },
          { key: 'project_code', header: t('المشروع', 'Project'), render: (row) => row.project_code || '—' },
          { key: 'version_no', header: t('النسخة', 'Version'), render: (row) => String(row.version_no ?? '—') },
          { key: 'status', header: t('الحالة', 'Status'), render: (row) => <TechStatus code={row.status} label={boqStatusLabel(row.status, lang)} /> },
        ]}
      />
      <TechPager lang={lang} total={total} limit={25} offset={offset} onPage={setOffset} />
    </div>
  );
}
