import assert from 'node:assert/strict';
import { DyarApiError } from './dyar-api.ts';
import {
  followUpComplete,
  followUpStarted,
  intakeFinishSummary,
  isUncertainMutationError,
  saveDraftsSequentially,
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

  const recovered = await saveDraftsSequentially<IntakeDraft & { address: string }>(
    [{ key: 'u', address: 'villa', saved: false }],
    async () => {
      throw new DyarApiError(0, 'NETWORK', 'timeout after write');
    },
    () => undefined,
    async (_draft, known) => (known.size ? null : 'recovered-1')
  );
  assert.equal(recovered[0]?.id, 'recovered-1');
  assert.equal(recovered[0]?.saved, true);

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
