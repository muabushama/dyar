import assert from 'node:assert/strict';
import { DyarApiError } from './dyar-api.ts';
import {
  followUpComplete,
  followUpStarted,
  identifyUncertainMutation,
  intakeFinishSummary,
  isUncertainMutationError,
  MutationReconcileError,
  opportunityMutationFingerprint,
  saveDraftsSequentially,
  unitMutationFingerprint,
  type IntakeDraft,
} from './crm-intake-save.ts';

async function main() {
  assert.equal(isUncertainMutationError(new DyarApiError(0, 'NETWORK', 'down')), true);
  assert.equal(isUncertainMutationError(new DyarApiError(409, 'CONFLICT', 'dup')), false);
  assert.equal(followUpStarted({ date: '', time: '', notes: '', assignedUserId: '' }), false);
  assert.equal(followUpStarted({ date: '2026-12-27', time: '', notes: '', assignedUserId: '' }), true);
  assert.equal(followUpComplete({ date: '2026-12-27', time: '', notes: 'call' }), false);
  assert.equal(followUpComplete({ date: '2026-12-27', time: '10:00', notes: 'call' }), true);

  const snapshots: string[][] = [];
  const drafts: Array<IntakeDraft & { address: string }> = [
    { key: 'a', address: 'one', saved: false },
    { key: 'b', address: 'two', saved: false },
  ];
  await assert.rejects(
    () =>
      saveDraftsSequentially(
        drafts,
        async (draft) => {
          if (draft.key === 'b') throw new Error('second failed');
          return { id: `id-${draft.key}` };
        },
        (next) => snapshots.push(next.filter((item) => item.saved).map((item) => item.id || ''))
      ),
    /second failed/
  );
  assert.deepEqual(snapshots[snapshots.length - 1], ['id-a']);

  const villaDraft = {
    address: '12 Nile',
    unitType: 'villa',
    areaName: '',
    areaM2: '',
    finishingStatus: '',
    notes: '',
  };
  const sameAddress = [
    { id: 'u-old', address: '12 Nile', unit_type: 'apartment', area_name: '', area_m2: '', finishing_status: '', survey_notes: '' },
    { id: 'u-new', address: '12 Nile', unit_type: 'villa', area_name: '', area_m2: '', finishing_status: '', survey_notes: '' },
  ];
  const unique = identifyUncertainMutation(
    sameAddress,
    new Set(),
    (unit) => unitMutationFingerprint(unit, villaDraft),
    (unit) => unit.id
  );
  assert.equal(unique.status, 'identified');
  if (unique.status === 'identified') assert.equal(unique.id, 'u-new');

  const addressOnly = identifyUncertainMutation(
    sameAddress,
    new Set(),
    (unit) => unit.address.trim() === '12 Nile',
    (unit) => unit.id
  );
  assert.equal(addressOnly.status, 'ambiguous');
  if (addressOnly.status === 'ambiguous') {
    assert.deepEqual(
      addressOnly.candidates.map((item) => item.id),
      ['u-old', 'u-new']
    );
  }

  const twins = [
    { id: 'u1', address: '12 Nile', unit_type: 'villa', area_name: '', area_m2: '', finishing_status: '', survey_notes: '' },
    { id: 'u2', address: '12 Nile', unit_type: 'villa', area_name: '', area_m2: '', finishing_status: '', survey_notes: '' },
  ];
  const ambiguousUnits = identifyUncertainMutation(
    twins,
    new Set(),
    (unit) => unitMutationFingerprint(unit, villaDraft),
    (unit) => unit.id
  );
  assert.equal(ambiguousUnits.status, 'ambiguous');

  const unresolvedUnits = identifyUncertainMutation(
    sameAddress,
    new Set(['u-new']),
    (unit) => unitMutationFingerprint(unit, villaDraft),
    (unit) => unit.id
  );
  assert.equal(unresolvedUnits.status, 'unresolved');

  const locationOnlyLeads = [
    {
      id: 'l1',
      customer_id: 'c1',
      ar_loc: 'Maadi',
      en_loc: 'Maadi',
      area: '120',
      ar_finish: 'core',
      en_finish: 'core',
      unit_id: null,
      source: null,
      campaign_id: null,
      assigned_user_id: null,
    },
    {
      id: 'l2',
      customer_id: 'c1',
      ar_loc: 'Maadi',
      en_loc: 'Maadi',
      area: '200',
      ar_finish: 'luxury',
      en_finish: 'luxury',
      unit_id: 'unit-2',
      source: 'referral',
      campaign_id: null,
      assigned_user_id: 'user-1',
    },
  ];
  const draftLead = {
    customerId: 'c1',
    location: 'Maadi',
    area: '200',
    finishing: 'luxury',
    unitId: 'unit-2',
    source: 'referral',
    campaignId: '',
    assignedUserId: 'user-1',
  };
  const locationOnly = identifyUncertainMutation(
    locationOnlyLeads,
    new Set(),
    (lead) => lead.ar_loc.trim() === 'Maadi',
    (lead) => lead.id
  );
  assert.equal(locationOnly.status, 'ambiguous');

  const locationNotProof = identifyUncertainMutation(
    locationOnlyLeads,
    new Set(),
    (lead) =>
      opportunityMutationFingerprint(lead, {
        customerId: 'c1',
        location: 'Maadi',
        area: '999',
        finishing: 'other',
      }),
    (lead) => lead.id
  );
  assert.equal(locationNotProof.status, 'unresolved');

  const uniqueLead = identifyUncertainMutation(
    locationOnlyLeads,
    new Set(),
    (lead) => opportunityMutationFingerprint(lead, draftLead),
    (lead) => lead.id
  );
  assert.equal(uniqueLead.status, 'identified');
  if (uniqueLead.status === 'identified') assert.equal(uniqueLead.id, 'l2');

  const recovered = await saveDraftsSequentially<IntakeDraft>(
    [{ key: 'u', saved: false }],
    async () => {
      throw new DyarApiError(0, 'NETWORK', 'timeout after write');
    },
    () => undefined,
    async () => ({ status: 'identified', id: 'recovered-1' })
  );
  assert.equal(recovered[0]?.id, 'recovered-1');
  assert.equal(recovered[0]?.saved, true);

  const blockedSnapshots: IntakeDraft[][] = [];
  await assert.rejects(
    () =>
      saveDraftsSequentially(
        [
          { key: 'ok', saved: false },
          { key: 'maybe', saved: false },
        ],
        async (draft) => {
          if (draft.key === 'maybe') throw new DyarApiError(504, 'GATEWAY', 'timeout');
          return { id: 'saved-ok' };
        },
        (next) => blockedSnapshots.push(next.map((item) => ({ ...item }))),
        async () => ({
          status: 'ambiguous',
          candidates: [
            { id: 'x1', label: 'A' },
            { id: 'x2', label: 'B' },
          ],
        })
      ),
    (error: unknown) => error instanceof MutationReconcileError && error.kind === 'ambiguous'
  );
  const afterAmbiguous = blockedSnapshots[blockedSnapshots.length - 1];
  assert.equal(afterAmbiguous?.[0]?.id, 'saved-ok');
  assert.equal(afterAmbiguous?.[0]?.saved, true);
  assert.equal(afterAmbiguous?.[1]?.id, undefined);
  assert.equal(afterAmbiguous?.[1]?.retryBlocked, true);
  assert.equal(afterAmbiguous?.[1]?.reconcileCandidates?.length, 2);

  let createCalls = 0;
  await assert.rejects(
    () =>
      saveDraftsSequentially(
        [
          { key: 'ok', id: 'saved-ok', saved: true },
          {
            key: 'maybe',
            saved: false,
            retryBlocked: true,
            reconcileCandidates: [
              { id: 'x1', label: 'A' },
              { id: 'x2', label: 'B' },
            ],
          },
        ],
        async () => {
          createCalls += 1;
          return { id: 'dup' };
        },
        () => undefined
      ),
    (error: unknown) => error instanceof MutationReconcileError && error.kind === 'ambiguous'
  );
  assert.equal(createCalls, 0);

  await assert.rejects(
    () =>
      saveDraftsSequentially(
        [{ key: 'ghost', saved: false }],
        async () => {
          throw new DyarApiError(0, 'NETWORK', 'timeout');
        },
        () => undefined,
        async () => ({ status: 'unresolved' })
      ),
    (error: unknown) => error instanceof MutationReconcileError && error.kind === 'unresolved'
  );

  const skipped = await saveDraftsSequentially(
    [{ key: 'done', id: 'existing', saved: true, address: 'keep' }],
    async () => {
      throw new Error('must not create again');
    },
    () => undefined
  );
  assert.equal(skipped[0]?.id, 'existing');

  const summary = intakeFinishSummary({
    reused: false,
    unitCount: 1,
    opportunityCount: 1,
    followSaved: true,
    existingCustomer: 'Existing customer',
    newCustomer: 'New customer',
    units: 'units',
    opportunities: 'opportunities',
    followScheduled: 'Follow-up scheduled',
    noFollow: 'No follow-up',
  });
  assert.equal(summary, 'New customer · 1 units · 1 opportunities · Follow-up scheduled');

  console.log('crm-intake-save tests passed');
}

void main();
