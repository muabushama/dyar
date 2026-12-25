'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, DataTable, ErrorState, Skeleton, Surface } from '@/components/ui';
import { isAccessDenied } from '@/lib/dyar-api';
import { queryCacheIdentity } from '@/lib/query-cache';
import { getSyncEpoch } from '@/lib/sync/session-epoch';
import { useResourceSync } from '@/lib/sync/use-resource-sync';
import { RESOURCE_FAMILIES } from '@/lib/sync/registry';
import type { Lang } from '@/lib/dyar-types';
import { getTechRoom, listTechRooms, updateTechRequirement, type TechRoomDetail, type TechRoomRow } from '@/lib/tech-api';
import { matchesTechRecord } from '@/lib/tech-record';
import { formatQuantity, requirementStatusLabel, roomTypeLabel } from '@/lib/tech-labels';
import { BackLink, PageIntro, TechPager, TechStatus, TechToolbar, later, tFor, useDebouncedSearch } from './tech-ui';

export function TechRequirementsPanel({
  lang,
  visible,
  recordId,
  projectId,
  can,
  drawerDirty,
  onOpenList,
  onOpenRecord,
  onAddRoom,
  onAddRequirement,
  onToast,
}: {
  lang: Lang;
  visible: boolean;
  recordId: string | null;
  projectId: string | null;
  can: (code: string) => boolean;
  drawerDirty?: boolean;
  onOpenList: () => void;
  onOpenRecord: (id: string) => void;
  onAddRoom: () => void;
  onAddRequirement: () => void;
  onToast: (msg: string, tone?: 'success' | 'danger') => void;
}) {
  const t = tFor(lang);
  const tRef = useRef(t);
  tRef.current = t;
  const { search, onSearch, q } = useDebouncedSearch();
  const [rows, setRows] = useState<TechRoomRow[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [detail, setDetail] = useState<TechRoomDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const gen = useRef(0);
  const [qtyDraft, setQtyDraft] = useState<Record<string, string>>({});
  const sessionKey = `${recordId || 'list'}:${projectId || ''}:${queryCacheIdentity()}`;
  const qtyDirty = Object.keys(qtyDraft).length > 0;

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
          const next = await getTechRoom(recordId, init);
          if (n !== gen.current || epoch !== getSyncEpoch() || identity !== queryCacheIdentity()) return;
          if (!matchesTechRecord(recordId, next.room?.id)) {
            setDetail(null);
            setError(translate('الغرفة غير موجودة', 'Room not found'));
            return;
          }
          setDetail(next);
        } else {
          const next = await listTechRooms({ q, limit: 25, offset, projectId: projectId || undefined }, init);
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

  useResourceSync([RESOURCE_FAMILIES.techRequirements], {
    visible,
    dirty: Boolean(drawerDirty) || qtyDirty,
    onInvalidate: ({ fresh }) => void load(fresh),
    onConflict: () =>
      onToast(
        t('تم تحديث السجل من موظف آخر. احفظ مسودتك قبل إعادة التحميل.', 'Another employee updated this record. Keep your draft, then reload to inspect the latest version.'),
        'danger'
      ),
  });

  const room = detail?.room;
  const live = matchesTechRecord(recordId, room?.id);
  const requirements = detail?.requirements || [];

  if (error) return <ErrorState message={error} />;
  if (loading && !rows.length && !detail) return <Skeleton className="h-40" />;

  if (recordId && live && room?.id) {
    return (
      <div className="flex flex-col gap-4">
        <BackLink onClick={onOpenList}>{t('كل الغرف', 'All rooms')}</BackLink>
        <PageIntro
          title={room.name}
          description={`${room.project_code || ''} · ${roomTypeLabel(room.room_type, lang)}`}
          actions={
            can('technical_office.manage') ? (
              <Button size="sm" onClick={onAddRequirement}>{t('إضافة متطلب', 'Add requirement')}</Button>
            ) : null
          }
        />
        <Surface className="p-0 overflow-auto">
          <DataTable
            rows={requirements}
            rowKey={(row) => row.id}
            empty={t('لا متطلبات', 'No requirements')}
            columns={[
              { key: 'description', header: t('الوصف', 'Description'), render: (row) => row.description || '—' },
              { key: 'product_name', header: t('المنتج', 'Product'), render: (row) => row.product_name || '—' },
              {
                key: 'quantity',
                header: t('الكمية', 'Qty'),
                render: (row) =>
                  can('technical_office.manage') && row.status === 'draft' ? (
                    <div className="flex items-center gap-2">
                      <input
                        className="h-9 w-24 rounded border border-outline-variant bg-surface px-2 font-body text-body-sm"
                        value={qtyDraft[row.id] ?? row.quantity ?? ''}
                        onChange={(e) => setQtyDraft((current) => ({ ...current, [row.id]: e.target.value }))}
                        aria-label={t('الكمية', 'Qty')}
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          void updateTechRequirement(row.id, { quantity: qtyDraft[row.id] ?? row.quantity ?? '' })
                            .then(() => { onToast(t('حُفظت الكمية', 'Quantity saved')); setQtyDraft((current) => { const next = { ...current }; delete next[row.id]; return next; }); })
                            .catch((err) => onToast(err instanceof Error ? err.message : t('فشل الحفظ', 'Save failed'), 'danger'));
                        }}
                      >
                        {t('حفظ', 'Save')}
                      </Button>
                    </div>
                  ) : (
                    formatQuantity(row.quantity, row.uom_code)
                  ),
              },
              {
                key: 'status',
                header: t('الحالة', 'Status'),
                render: (row) => <TechStatus code={row.status} label={requirementStatusLabel(row.status, lang)} />,
              },
              {
                key: 'id',
                header: '',
                render: (row) =>
                  can('technical_office.manage') && row.status === 'draft' ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        void updateTechRequirement(row.id, { status: 'confirmed' })
                          .then(() => onToast(t('أُكد المتطلب', 'Requirement confirmed')))
                          .catch((err) => onToast(err instanceof Error ? err.message : t('فشل التأكيد', 'Confirm failed'), 'danger'));
                      }}
                    >
                      {t('تأكيد', 'Confirm')}
                    </Button>
                  ) : null,
              },
            ]}
          />
        </Surface>
      </div>
    );
  }

  if (recordId && !loading && !live) {
    return <ErrorState message={t('الغرفة غير موجودة', 'Room not found')} />;
  }

  return (
    <div className="flex flex-col gap-4">
      <PageIntro
        title={t('متطلبات العملاء', 'Customer requirements')}
        description={t('غرف ومتطلبات مرتبطة بملف العمل', 'Rooms and requirements on the workspace')}
        actions={can('technical_office.manage') ? <Button size="sm" onClick={onAddRoom}>{t('إضافة غرفة', 'Add room')}</Button> : null}
      />
      <TechToolbar search={search} onSearch={(value) => { onSearch(value); setOffset(0); }} searchLabel={t('بحث باسم الغرفة', 'Search room name')} />
      <DataTable
        rows={rows}
        rowKey={(row) => row.id}
        empty={t('لا غرف', 'No rooms')}
        columns={[
          { key: 'name', header: t('الغرفة', 'Room'), render: (row) => (
            <button type="button" className="text-primary underline" onClick={() => onOpenRecord(row.id)}>{row.name}</button>
          ) },
          { key: 'room_type', header: t('النوع', 'Type'), render: (row) => roomTypeLabel(row.room_type, lang) },
          { key: 'project_code', header: t('المشروع', 'Project'), render: (row) => row.project_code || '—' },
        ]}
      />
      <TechPager lang={lang} total={total} limit={25} offset={offset} onPage={setOffset} />
    </div>
  );
}
